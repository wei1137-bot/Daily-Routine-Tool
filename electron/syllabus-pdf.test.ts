import { describe, expect, it } from 'vitest'
import { extractPdfDocument, extractPdfText } from './syllabus-parser'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseService } from './database'
import { AssistantTools } from './assistant-tools'

function textPdf(value: string) {
  const escaped = value.replace(/([\\()])/g, '\\$1')
  const stream = `BT /F1 18 Tf 72 720 Td (${escaped}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(stream, 'ascii')} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ]
  let document = '%PDF-1.4\n'
  const offsets = [0]
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(document, 'ascii'))
    document += `${index + 1} 0 obj\n${object}\nendobj\n`
  })
  const xrefOffset = Buffer.byteLength(document, 'ascii')
  document += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  document += offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
  document += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  return Buffer.from(document, 'ascii')
}

describe('packaged-compatible PDF parsing', () => {
  it('extracts text with the explicitly embedded PDF worker', async () => {
    await expect(extractPdfText(textPdf('Daily Routine syllabus'))).resolves.toContain('Daily Routine syllabus')
  })

  it('preserves PDF page metadata for syllabus evidence', async () => {
    const document = await extractPdfDocument(textPdf('Attendance is required.'))
    expect(document.pages).toHaveLength(1)
    expect(document.pages[0]).toMatchObject({ page:1 })
    expect(document.pages[0].text).toContain('Attendance is required.')
  })
  it('lets the assistant read and cache a manually attached PDF without changing source fields', async () => {
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'assistant-pdf-'))
    try {
      const pdf=path.join(root,'syllabus.pdf')
      fs.writeFileSync(pdf,textPdf('Attendance is optional.'))
      const database=await DatabaseService.create(path.join(root,'db.sqlite'))
      database.saveCourse({id:'pdf',code:'TEST 101',name:'Test',instructor:'',term:'Fall 2026',timezone:'America/New_York',colorKey:'blue',notes:''})
      database.saveSyllabus({courseId:'pdf',filePath:pdf,fileName:'syllabus.pdf',rawSummary:'Manual summary',attendancePolicy:'',officeHours:'',latePolicy:''})
      const tools=new AssistantTools(database,()=>{},()=>{})
      const result=await tools.execute('get_syllabus',{courseId:'pdf'}) as any
      expect(result.original).toContain('Attendance is optional.')
      expect(result.sourceHash).toHaveLength(64)
      expect(database.getState().syllabi[0]).toMatchObject({rawSummary:'Manual summary',rawText:result.original,filePath:pdf})
    } finally { fs.rmSync(root,{recursive:true,force:true}) }
  })
})

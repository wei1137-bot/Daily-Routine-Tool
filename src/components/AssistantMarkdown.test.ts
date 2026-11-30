import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AssistantMarkdown } from './AssistantMarkdown'
const render = (text:string) => renderToStaticMarkup(createElement(AssistantMarkdown, { text }))
describe('assistant formatted replies', () => {
  it('renders Chinese course names in bold and preserves italic and inline code', () => {
    const html=render('你正在查看 **MA 351：初等线性代数**。\n\n*请留意* `HW1`。')
    expect(html).toContain('<strong>MA 351：初等线性代数</strong>')
    expect(html).toContain('<em>请留意</em>');expect(html).toContain('<code>HW1</code>')
    expect(html).not.toContain('**MA')
  })
  it('renders headings, ordered lists, task lists and tables', () => {
    const html=render('## 本周计划\n\n1. 复习\n2. 完成作业\n\n- [x] 已完成\n\n|课程|计划|\n|---|---|\n|MA 351|周日|')
    expect(html).toContain('<h2>本周计划</h2>');expect(html).toContain('<ol>')
    expect(html).toContain('type="checkbox"');expect(html).toContain('<table>')
    expect(html).toContain('assistant-table-scroll')
  })
  it('handles partially streamed text and unfinished code blocks without losing content', () => {
    expect(render('现在 **MA 351')).toContain('MA 351')
    const html=render('```python\nprint("中文")\n')
    expect(html).toContain('<pre>');expect(html).toContain('print(')
    expect(html).toContain('中文')
  })
  it('does not execute raw HTML, use unsafe links, or automatically fetch images', () => {
    const html=render('<script>alert(1)</script>\n\n[危险](javascript:alert(1))\n\n![图片](https://example.test/tracker.png)\n\n[课程网页](https://example.test/course)')
    expect(html).not.toContain('<script>');expect(html).not.toContain('javascript:')
    expect(html).not.toContain('<img');expect(html).not.toContain('tracker.png')
    expect(html).toContain('href="https://example.test/course"')
    expect(html).toContain('rel="noopener noreferrer"')
  })
})

import { memo } from 'react'
import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

const plugins = [remarkGfm]
const components:Components = {
  table:({ children }) => <div className="assistant-table-scroll"><table>{children}</table></div>,
  // Replies render as text/formatting; remote images do not load automatically.
  img:({ alt }) => <span>{alt}</span>,
  a:({ href, children }) => {
    if (!href || !/^https?:\/\//i.test(href)) return <span>{children}</span>
    return <a href={href} target="_blank" rel="noopener noreferrer" onClick={(event) => {
      event.preventDefault()
      void window.dailyRoutine.openExternalUrl(href).catch(() => undefined)
    }}>{children}</a>
  }
}

export const AssistantMarkdown = memo(function AssistantMarkdown({ text }: { text:string }) {
  return <div className="assistant-markdown"><Markdown remarkPlugins={plugins} components={components} skipHtml>{text}</Markdown></div>
})

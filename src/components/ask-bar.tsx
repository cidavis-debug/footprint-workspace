import { ArrowUp } from 'lucide-react'
import { useState } from 'react'

/** A question box that works from any screen: it opens Ask with the question already sent. */
export function AskBar({ onAsk, placeholder = 'Ask anything about your design…' }: { onAsk: (question: string) => void; placeholder?: string }) {
  const [value, setValue] = useState('')
  const send = () => { const q = value.trim(); if (!q) return; setValue(''); onAsk(q) }
  return <form className="at-askbar" role="search" onSubmit={e => { e.preventDefault(); send() }}>
    <input aria-label="Ask your workspace" placeholder={placeholder} value={value} onChange={e => setValue(e.target.value)} maxLength={500} />
    <button type="submit" aria-label="Send question" title="Send question" disabled={!value.trim()}><ArrowUp size={18} aria-hidden="true" /></button>
  </form>
}

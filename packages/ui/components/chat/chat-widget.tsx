'use client'

import * as React from 'react'
import { MessageSquare, Minimize2, MoreVertical, X } from 'lucide-react'
import { cn } from '../../utils/cn'
import { Button } from '../button'
import { ChatHeader } from './chat-header'
import { MessageList } from './message-list'
import { ChatInput } from './chat-input'
import { StudentEligibilityDisclaimer } from './student-eligibility-disclaimer'

export interface ChatWidgetProps {
  messages: Array<{
    id: string
    role: 'user' | 'assistant'
    content: string
    timestamp?: Date
    toolCalls?: Array<{
      toolName: string
      toolInput: Record<string, any>
      toolOutput: any
      status: 'running' | 'success' | 'error'
    }>
    citations?: Array<{
      title: string
      url: string
    }>
  }>
  input: string
  isLoading: boolean
  onInputChange: (value: string) => void
  onSubmit: (e: React.FormEvent) => void
  onStop?: () => void
  className?: string
  /** PRD v2.2 — show persistent compliance authority banner (student-facing AI). */
  showStudentEligibilityDisclaimer?: boolean
  /** Start expanded (useful for dedicated /chat pages). */
  defaultOpen?: boolean
  /** Render inline inside a flex container rather than fixed floating overlay. */
  embedded?: boolean
}

export function ChatWidget({
  messages,
  input,
  isLoading,
  onInputChange,
  onSubmit,
  onStop,
  className,
  showStudentEligibilityDisclaimer = false,
  defaultOpen = false,
  embedded = false,
}: ChatWidgetProps) {
  const [isOpen, setIsOpen] = React.useState(defaultOpen || embedded)
  const [isFullscreen, setIsFullscreen] = React.useState(false)

  // Keyboard shortcuts
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl/Cmd + K to focus chat
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault()
        setIsOpen(true)
      }
      // Escape to minimize
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen])

  if (!isOpen && !embedded) {
    return (
      <button
        onClick={() => setIsOpen(true)}
        title={
          showStudentEligibilityDisclaimer
            ? 'Preliminary guidance only. Official eligibility comes from your athletics compliance office.'
            : undefined
        }
        className={cn(
          'fixed bottom-4 right-4 md:bottom-6 md:right-6',
          'h-14 w-14 rounded-full bg-brand-primary text-white shadow-lg',
          'hover:bg-brand-primary/90 transition-all',
          'flex items-center justify-center',
          'focus:outline-none focus:ring-2 focus:ring-brand-primary focus:ring-offset-2',
          className
        )}
        aria-label="Open AI Assistant"
      >
        <MessageSquare className="h-6 w-6" />
      </button>
    )
  }

  return (
    <div
      className={cn(
        embedded
          ? 'relative w-full h-full flex flex-col bg-white'
          : cn(
              'fixed z-50',
              isFullscreen
                ? 'inset-0'
                : 'bottom-4 right-4 md:bottom-6 md:right-6 w-[calc(100vw-2rem)] md:w-[400px] h-[600px]',
              'max-w-full max-h-[calc(100vh-2rem)]',
              'md:max-h-[600px]',
              'flex flex-col',
              'bg-white rounded-lg shadow-2xl border border-gray-200'
            ),
        className
      )}
    >
      <ChatHeader
        onMinimize={embedded ? undefined : () => setIsOpen(false)}
        onToggleFullscreen={embedded ? undefined : () => setIsFullscreen(!isFullscreen)}
        isFullscreen={isFullscreen}
      />

      {showStudentEligibilityDisclaimer ? <StudentEligibilityDisclaimer /> : null}

      <MessageList messages={messages} isLoading={isLoading} onSelectPrompt={onInputChange} />

      <ChatInput
        value={input}
        onChange={onInputChange}
        onSubmit={onSubmit}
        onStop={onStop}
        isLoading={isLoading}
        disabled={isLoading}
      />
    </div>
  )
}
// apps/web/src/components/ui/formatted-text.tsx
// Lightweight component for rendering multi-line text with code block support
// No external Markdown library needed - handles fenced code blocks only

import * as React from 'react';
import { cn } from '@/lib/utils';

interface FormattedTextProps {
  /** Text content that may contain newlines and fenced code blocks */
  text: string;
  /** Additional className for the container */
  className?: string;
}

/**
 * Renders text with proper whitespace handling and code block support.
 * Handles fenced code blocks (```language ... ```) with syntax highlighting styling.
 * Preserves newlines in regular text.
 */
export function FormattedText({ text, className }: FormattedTextProps) {
  const parts = parseTextWithCodeBlocks(text);

  return (
    <div className={cn('text-sm', className)}>
      {parts.map((part, idx) =>
        part.type === 'code' ? (
          <CodeBlock key={idx} language={part.language} content={part.content} />
        ) : (
          <span key={idx} className="whitespace-pre-line">
            {part.content}
          </span>
        )
      )}
    </div>
  );
}

interface CodeBlockProps {
  language?: string;
  content: string;
}

function CodeBlock({ language, content }: CodeBlockProps) {
  return (
    <div className="my-2 rounded-md bg-secondary/50 border border-border overflow-x-auto">
      {language && (
        <div className="px-3 py-1 text-xs text-muted-foreground border-b border-border bg-secondary/30">
          {language}
        </div>
      )}
      <pre className="p-3 text-xs font-mono overflow-x-auto">
        <code>{content}</code>
      </pre>
    </div>
  );
}

interface ParsedPart {
  type: 'text' | 'code';
  content: string;
  language?: string;
}

/**
 * Parse text into alternating text and code block segments.
 * Handles fenced code blocks with optional language specifier.
 */
function parseTextWithCodeBlocks(text: string): ParsedPart[] {
  const parts: ParsedPart[] = [];
  // Match fenced code blocks: ```language\ncontent\n```
  const codeBlockRegex = /```(\w*)\n?([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = codeBlockRegex.exec(text)) !== null) {
    // Add text before this code block
    if (match.index > lastIndex) {
      const textContent = text.slice(lastIndex, match.index);
      if (textContent.trim()) {
        parts.push({ type: 'text', content: textContent });
      }
    }

    // Add the code block
    const language = match[1] || undefined;
    const codeContent = match[2].trim();
    if (codeContent) {
      parts.push({ type: 'code', content: codeContent, language });
    }

    lastIndex = match.index + match[0].length;
  }

  // Add remaining text after last code block
  if (lastIndex < text.length) {
    const remainingText = text.slice(lastIndex);
    if (remainingText.trim()) {
      parts.push({ type: 'text', content: remainingText });
    }
  }

  // If no code blocks found, return the entire text
  if (parts.length === 0 && text.trim()) {
    parts.push({ type: 'text', content: text });
  }

  return parts;
}

export default FormattedText;

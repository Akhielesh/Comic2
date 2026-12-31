import React, { useMemo, useRef } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import { AnswerArriving, JustWritten, StillArriving } from './answerContext';
import { CodeBlock } from './CodeBlock';
import { MarkdownTable } from './MarkdownTable';
import { splitSettledMarkdown } from './settledMarkdown';
import '../messageBody.css';

// Same sanitize policy as MessageBody, plus <u>.
const sanitizeSchema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames || []), 'u'],
  attributes: { ...defaultSchema.attributes, u: [] }
};

const components: Components = {
  // Fenced/multiline code → rich CodeBlock (copy / download / collapse).
  // Inline code stays a plain <code>.
  code({ className, children }) {
    const text = String(children ?? '').replace(/\n$/, '');
    const match = /language-([\w+#.-]+)/.exec(className || '');
    const multiline = text.includes('\n');
    if (!match && !multiline) {
      return <code className={className}>{children}</code>;
    }
    return <CodeBlock code={text} lang={match ? match[1] : ''} />;
  },
  // CodeBlock renders its own container, so don't wrap it in another <pre>.
  pre({ children }) {
    return <>{children}</>;
  },
  // Replace static GFM tables with an interactive (sortable + searchable) table.
  table({ node, children }) {
    return <MarkdownTable node={node} children={children} />;
  },
  // Open links in a new tab.
  a({ href, children }) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  }
};

// Hoisted to module scope so ReactMarkdown sees a STABLE plugin-array identity across
// renders. A fresh array literal each render (the old inline `[remarkGfm]` /
// `[[rehypeSanitize, sanitizeSchema]]`) makes react-markdown re-run the whole
// remark→rehype→sanitize parse even when `text` is unchanged.
const REMARK_PLUGINS: React.ComponentProps<typeof ReactMarkdown>['remarkPlugins'] = [remarkGfm];
const REHYPE_PLUGINS: React.ComponentProps<typeof ReactMarkdown>['rehypePlugins'] = [[rehypeSanitize, sanitizeSchema]];

interface ChatMarkdownProps {
  text: string;
  className?: string;
  /** The answer is still arriving: finished blocks are parsed once, and only the last one again as it grows. */
  streaming?: boolean;
}

const MarkdownBlock = React.memo<{ text: string }>(({ text }) => (
  <ReactMarkdown remarkPlugins={REMARK_PLUGINS} rehypePlugins={REHYPE_PLUGINS} components={components}>
    {text}
  </ReactMarkdown>
));
MarkdownBlock.displayName = 'MarkdownBlock';

const StreamedBlocks: React.FC<{ text: string; streaming: boolean }> = ({ text, streaming }) => {
  const { settled, tail } = useMemo(() => splitSettledMarkdown(text), [text]);
  // Only the last block can still grow.
  return (
    <JustWritten.Provider value>
      <AnswerArriving.Provider value={streaming}>
        {[...settled, tail].map((block, i) => (
          <StillArriving.Provider key={i} value={streaming && i === settled.length}>
            <MarkdownBlock text={block} />
          </StillArriving.Provider>
        ))}
      </AnswerArriving.Provider>
    </JustWritten.Provider>
  );
};

// Memoized: the thread re-renders as an answer streams, and without this every earlier answer would be parsed again
// each time. The props are primitives, so the default comparison is exactly right.
export const ChatMarkdown = React.memo<ChatMarkdownProps>(({ text, className = '', streaming = false }) => {
  // An answer that arrived here keeps its blocks when it is done: rendering it whole then would rebuild every node
  // under the reader (a selection, an opened code block, a sorted table).
  const inBlocks = useRef(streaming);
  if (streaming) inBlocks.current = true;
  return (
    <div className={`message-body ${className}`}>
      {inBlocks.current ? <StreamedBlocks text={text} streaming={streaming} /> : <MarkdownBlock text={text} />}
    </div>
  );
});
ChatMarkdown.displayName = 'ChatMarkdown';

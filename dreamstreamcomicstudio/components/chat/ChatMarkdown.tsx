import React, { useMemo, useRef } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import { CodeBlock } from './CodeBlock';
import { MarkdownTable } from './MarkdownTable';
import { splitSettledMarkdown } from './settledMarkdown';
import { AnswerLink, CiteMark } from './AnswerLink';
import { CITE_ATTR, rehypeCites } from './answerCites';
import { FILE_CITE_ATTR, FileCiteContext, rehypeFileCites } from './files/fileCiteMarks';
import { AnswerPicture } from './files/AnswerPicture';
import '../messageBody.css';

// Same sanitize policy as MessageBody, plus <u>.
const sanitizeSchema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames || []), 'u'],
  attributes: { ...defaultSchema.attributes, u: [] }
};

/** "[Lease.pdf, p. 12]": a mark that opens the file there, when this chat has it; else the words as they were. */
const FileCite: React.FC<{ words: string; children: React.ReactNode }> = ({ words, children }) => {
  const Mark = React.useContext(FileCiteContext);
  return Mark ? <Mark words={words}>{children}</Mark> : <>{children}</>;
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
  // A link shows what its page says (the words that came with the answer) and opens in a new tab.
  a({ href, children }) {
    return <AnswerLink href={href}>{children}</AnswerLink>;
  },
  // Where words from outside were read, a picture from the web waits to be asked for (files/pictureRule.ts).
  img({ src, alt, title }) {
    return <AnswerPicture src={typeof src === 'string' ? src : undefined} alt={alt} title={title} />;
  },
  // A source number (answerCites.ts); any other superscript is one.
  sup({ node, children }) {
    const place = node?.properties?.[FILE_CITE_ATTR];
    if (typeof place === 'string') return <FileCite words={place}>{children}</FileCite>;
    const numbers = node?.properties?.[CITE_ATTR];
    if (typeof numbers !== 'string') {
      // A footnote's number: AnswerLink draws it as a mark when the footnote is a source.
      return <sup>{children}</sup>;
    }
    return <CiteMark numbers={numbers.split(',').map(Number)} said={children} />;
  }
};

// Hoisted to module scope so ReactMarkdown sees a STABLE plugin-array identity across
// renders. A fresh array literal each render (the old inline `[remarkGfm]` /
// `[[rehypeSanitize, sanitizeSchema]]`) makes react-markdown re-run the whole
// remark→rehype→sanitize parse even when `text` is unchanged.
const REMARK_PLUGINS: React.ComponentProps<typeof ReactMarkdown>['remarkPlugins'] = [remarkGfm];
const REHYPE_PLUGINS: React.ComponentProps<typeof ReactMarkdown>['rehypePlugins'] = [[rehypeSanitize, sanitizeSchema], rehypeCites, rehypeFileCites];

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

const StreamedBlocks: React.FC<{ text: string }> = ({ text }) => {
  const { settled, tail } = useMemo(() => splitSettledMarkdown(text), [text]);
  return (
    <>
      {[...settled, tail].map((block, i) => <MarkdownBlock key={i} text={block} />)}
    </>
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
      {inBlocks.current ? <StreamedBlocks text={text} /> : <MarkdownBlock text={text} />}
    </div>
  );
});
ChatMarkdown.displayName = 'ChatMarkdown';

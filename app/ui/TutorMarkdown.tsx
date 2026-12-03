import { parseTutorMarkdown, type InlineMarkdownNode, type MarkdownBlock } from "@/lib/tutor/markdown";

function InlineNodes({ nodes }: { nodes: InlineMarkdownNode[] }) {
  return <>{nodes.map((node, index) => {
    if (node.type === "strong") return <strong key={index}>{node.text}</strong>;
    if (node.type === "emphasis") return <em key={index}>{node.text}</em>;
    if (node.type === "code") return <code key={index}>{node.text}</code>;
    if (node.type === "link") return <a key={index} href={node.href} target={node.href.startsWith("http") ? "_blank" : undefined} rel={node.href.startsWith("http") ? "noreferrer noopener" : undefined}>{node.text}</a>;
    return <span key={index}>{node.text}</span>;
  })}</>;
}

function Block({ block, index }: { block: MarkdownBlock; index: number }) {
  if (block.type === "codeBlock") return <pre key={index}><code>{block.text}</code></pre>;
  if (block.type === "heading") {
    const content = <InlineNodes nodes={block.content} />;
    if (block.level === 1) return <h2 key={index}>{content}</h2>;
    if (block.level === 2) return <h3 key={index}>{content}</h3>;
    return <h4 key={index}>{content}</h4>;
  }
  if (block.type === "quote") return <blockquote key={index}><InlineNodes nodes={block.content} /></blockquote>;
  if (block.type === "list") {
    const items = block.items.map((item, itemIndex) => <li key={itemIndex}><InlineNodes nodes={item} /></li>);
    return block.ordered ? <ol key={index}>{items}</ol> : <ul key={index}>{items}</ul>;
  }
  return <p key={index}><InlineNodes nodes={block.content} /></p>;
}

export function TutorMarkdown({ content }: { content: string }) {
  return <div className="tutor-markdown">{parseTutorMarkdown(content).map((block, index) => <Block block={block} index={index} key={index} />)}</div>;
}

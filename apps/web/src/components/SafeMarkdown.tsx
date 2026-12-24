import { Fragment } from "react";
import { parseMarkdownBlocks, type InlineToken } from "@/lib/markdown";

function renderInline(tokens: InlineToken[], keyPrefix: string) {
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (token.type) {
      case "bold":
        return <strong key={key}>{token.value}</strong>;
      case "italic":
        return <em key={key}>{token.value}</em>;
      case "code":
        return (
          <code key={key} className="md-code">
            {token.value}
          </code>
        );
      default:
        return <Fragment key={key}>{token.value}</Fragment>;
    }
  });
}

/**
 * Safe Markdown renderer that produces React elements only.
 * Never uses dangerouslySetInnerHTML; raw HTML is rendered as plain escaped text.
 */
export function SafeMarkdown({ text }: { text: string }) {
  const blocks = parseMarkdownBlocks(text);

  return (
    <div className="md-content">
      {blocks.map((block, bIdx) => {
        if (block.type === "heading") {
          return (
            <div key={`b-${bIdx}`} className={`md-heading md-h${block.level}`}>
              {renderInline(block.tokens, `h-${bIdx}`)}
            </div>
          );
        }
        if (block.type === "ul") {
          return (
            <ul key={`b-${bIdx}`} className="md-list">
              {block.items.map((item, iIdx) => (
                <li key={`li-${bIdx}-${iIdx}`}>{renderInline(item, `ul-${bIdx}-${iIdx}`)}</li>
              ))}
            </ul>
          );
        }
        if (block.type === "ol") {
          return (
            <ol key={`b-${bIdx}`} className="md-list">
              {block.items.map((item, iIdx) => (
                <li key={`li-${bIdx}-${iIdx}`}>{renderInline(item, `ol-${bIdx}-${iIdx}`)}</li>
              ))}
            </ol>
          );
        }
        return (
          <p key={`b-${bIdx}`} className="md-para">
            {block.lines.map((line, lIdx) => (
              <Fragment key={`p-${bIdx}-${lIdx}`}>
                {lIdx > 0 && <br />}
                {renderInline(line, `p-${bIdx}-${lIdx}`)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}

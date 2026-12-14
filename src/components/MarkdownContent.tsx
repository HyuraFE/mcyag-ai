"use client";

import { isValidElement, useMemo, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { CodeBlock } from "@/components/CodeBlock";

export interface MarkdownContentProps {
  content: string;
  isStreaming?: boolean;
  className?: string;
}

const REMARK_PLUGINS = [remarkGfm];

function extractTextContent(node: ReactNode): string {
  if (typeof node === "string") return node;
  if (typeof node === "number") return String(node);
  if (Array.isArray(node)) {
    return node.map(extractTextContent).join("");
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractTextContent(node.props.children);
  }
  return "";
}

export function MarkdownContent({
  content,
  isStreaming = false,
  className,
}: MarkdownContentProps) {
  const components = useMemo<Components>(
    () => ({
      h1({ children }) {
        return (
          <h1 className="mt-5 mb-2.5 text-[20px] font-bold leading-[1.35] tracking-tight text-[var(--sk-ink)] first:mt-0">
            {children}
          </h1>
        );
      },
      h2({ children }) {
        return (
          <h2 className="mt-4 mb-2 text-[17.5px] font-bold leading-[1.4] tracking-tight text-[var(--sk-ink)] first:mt-0">
            {children}
          </h2>
        );
      },
      h3({ children }) {
        return (
          <h3 className="mt-3.5 mb-1.5 text-[16px] font-semibold leading-[1.45] text-[var(--sk-ink)] first:mt-0">
            {children}
          </h3>
        );
      },
      h4({ children }) {
        return (
          <h4 className="mt-3 mb-1 text-[15px] font-semibold leading-[1.5] text-[var(--sk-ink)] first:mt-0">
            {children}
          </h4>
        );
      },
      p({ children }) {
        return (
          <p className="my-2.5 break-words leading-[1.65] first:mt-0 last:mb-0">
            {children}
          </p>
        );
      },
      ul({ children }) {
        return (
          <ul className="my-2.5 list-disc space-y-1.5 pl-5 marker:text-[var(--sk-pri)] first:mt-0 last:mb-0">
            {children}
          </ul>
        );
      },
      ol({ children }) {
        return (
          <ol className="my-2.5 list-decimal space-y-1.5 pl-5 marker:font-semibold marker:text-[var(--sk-ink)] first:mt-0 last:mb-0">
            {children}
          </ol>
        );
      },
      li({ children }) {
        return <li className="break-words leading-[1.6]">{children}</li>;
      },
      blockquote({ children }) {
        return (
          <blockquote className="my-3 rounded-r-[8px] border-l-[3px] border-[var(--sk-pri)] bg-[var(--bg-page)] py-2 pr-3.5 pl-3.5 text-[var(--sk-ink)] first:mt-0 last:mb-0">
            {children}
          </blockquote>
        );
      },
      strong({ children }) {
        return (
          <strong className="font-semibold text-[var(--sk-ink)]">
            {children}
          </strong>
        );
      },
      em({ children }) {
        return <em className="italic text-[#3d396e]">{children}</em>;
      },
      hr() {
        return <hr className="my-4 border-t border-[var(--border-subtle)]" />;
      },
      a({ href, children }) {
        return (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="break-words font-medium text-[#4b42c3] underline decoration-[var(--sk-pri)] decoration-[1.5px] underline-offset-[3px] transition-colors hover:text-[var(--sk-ink)] hover:decoration-[var(--sk-acc)]"
          >
            {children}
          </a>
        );
      },
      pre({ children }) {
        if (
          isValidElement<{ className?: string; children?: ReactNode }>(children)
        ) {
          const codeClassName = children.props.className ?? "";
          const match = /language-([^\s]+)/i.exec(codeClassName);
          const lang = match ? match[1] : undefined;
          const rawCode = extractTextContent(children.props.children);
          return (
            <CodeBlock
              code={rawCode}
              language={lang}
              isStreaming={isStreaming}
            />
          );
        }

        return (
          <CodeBlock
            code={extractTextContent(children)}
            isStreaming={isStreaming}
          />
        );
      },
      code({ className: codeClassName, children, ...props }) {
        return (
          <code
            {...props}
            className={[
              "rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-1.5 py-0.5 font-mono text-[13px] font-medium text-[var(--sk-ink)] break-words",
              codeClassName,
            ]
              .filter(Boolean)
              .join(" ")}
          >
            {children}
          </code>
        );
      },
      table({ children }) {
        return (
          <div className="my-3 w-full overflow-x-auto">
            <table className="w-full border-collapse text-left text-[14px]">
              {children}
            </table>
          </div>
        );
      },
      thead({ children }) {
        return (
          <thead className="border-b-[1.5px] border-[var(--border-subtle)] bg-[var(--bg-sidebar)]">
            {children}
          </thead>
        );
      },
      tbody({ children }) {
        return (
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {children}
          </tbody>
        );
      },
      tr({ children }) {
        return <tr>{children}</tr>;
      },
      th({ children }) {
        return (
          <th className="px-3 py-2 font-semibold whitespace-nowrap text-[var(--sk-ink)]">
            {children}
          </th>
        );
      },
      td({ children }) {
        return (
          <td className="px-3 py-2 align-top text-[var(--sk-ink)]">
            {children}
          </td>
        );
      },
    }),
    [isStreaming]
  );

  return (
    <div
      className={[
        "min-w-0 max-w-full break-words text-[15px] leading-[1.65] text-[var(--sk-ink)]",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={components}>
        {content}
      </ReactMarkdown>
    </div>
  );
}

/** 공개 목록의 HTML을 구조로 읽습니다. 외부 리소스를 불러오거나 스크립트를 실행하지 않습니다. */
import { parseFragment, type DefaultTreeAdapterTypes as Html } from 'parse5';

export type HtmlElement = Html.Element;
const ignored = new Set(['script', 'style', 'template', 'noscript']);

export function parsePublicHtml(html: string) {
  return parseFragment(html, { sourceCodeLocationInfo: true });
}

export function attribute(element: HtmlElement | undefined, name: string) {
  return element?.attrs.find((attr) => attr.name === name)?.value ?? '';
}

// 브라우저가 생략된 종료 태그를 보완해도 잘린 결과를 정상으로 판단하지 않습니다.
export function isClosed(element: HtmlElement | undefined) {
  return Boolean(element?.sourceCodeLocation?.endTag);
}

function* visibleNodes(root: Html.ParentNode) {
  const stack = root.childNodes.slice().reverse();
  while (stack.length) {
    const node = stack.pop()!;
    if ('tagName' in node) {
      if (ignored.has(node.tagName) || node.attrs.some((attr) => attr.name === 'hidden')) continue;
      yield node;
      for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i]);
    } else if ('value' in node) {
      yield node;
    }
  }
}

export function elements(root: Html.ParentNode, tag: string, className?: string) {
  const result: HtmlElement[] = [];
  for (const node of visibleNodes(root)) {
    if (
      'tagName' in node &&
      node.tagName === tag &&
      (className === undefined || attribute(node, 'class') === className)
    )
      result.push(node);
  }
  return result;
}

export function visibleText(root: Html.ParentNode | undefined) {
  if (!root) return '';
  const parts: string[] = [];
  for (const node of visibleNodes(root)) {
    if ('value' in node) parts.push(node.value);
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

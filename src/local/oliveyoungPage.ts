/** 공식 매장 찾기의 공개 조회와 오특 화면에서 표시한 상품 카드만 읽습니다. */
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { OLIVEYOUNG_API as API } from '../services/oliveyoung/api.js';
import {
  buildOliveyoungHtmlPath,
  toOliveyoungHtmlResponse,
} from '../services/oliveyoung/htmlRoute.js';
import type { OliveyoungApiResponse } from '../services/oliveyoung/types.js';
import type { SafariWindow } from './safariWindow.js';

import { oliveyoungOperationKeys } from '../services/oliveyoung/transport.js';
import { directRouteSpecs } from '../utils/directRouteSpecs.js';

const timeoutMessage = '올리브영 Safari 조회 시간이 초과됐습니다.';
const invalid = '올리브영 공식 화면에서 조회 결과를 확인하지 못했습니다.';

export function remaining(deadline: number, signal?: AbortSignal) {
  if (signal?.aborted) throw new Error('올리브영 Safari 조회를 취소했습니다.');
  const left = Math.ceil(deadline - Date.now());
  if (!Number.isFinite(left) || left <= 0) throw new Error(timeoutMessage);
  return left;
}

function ready(deals: boolean) {
  return `(() => {
    if (document.readyState !== "complete") return "waiting";
    const text = document.body?.innerText || "";
    if (/Access Denied|Just a moment|잠시만 기다려|접근이 제한|자동입력/i.test(document.title + " " + text.slice(0, 350)))
      return "blocked";
    return ${deals} || /매장찾기|매장 찾기/.test(text) ? "ready" : "waiting";
  })()`;
}

const brandCards = `(() => {
  const root = document.querySelector(".today_specials_inner");
  const brand = root?.querySelector("ul.prod-list:not(#todaySpecial-container)");
  if (!brand?.querySelector("li[data-impression]")) return "waiting";
  const preview = document.querySelector(".comingSoonBan")?.outerHTML || "";
  return '<div class="today_specials_inner">' + brand.outerHTML + '</div>' + preview;
})()`;

function cards(start: number, reposition = false) {
  return `(() => {
    const list = document.querySelector("#todaySpecial-container");
    if (!list || list.children.length <= ${start}) {
      if (list && ${start} > 0) {
        const bottom = document.body.scrollHeight;
        const atEnd = window.scrollY + window.innerHeight >= bottom - 1;
        const y = ${reposition} && atEnd ? Math.max(0, window.scrollY - window.innerHeight) : bottom;
        window.scrollTo(0, y);
      }
      return "waiting";
    }
    return Array.from(list.children).slice(${start}, ${start + 10}).map(item => item.outerHTML).join("");
  })()`;
}

/** 4개 고정 경로에만 보냅니다. 본문은 실행 코드와 분리하고 로그인 정보는 전송하지 않습니다. */
function startQuery(path: string, body: Record<string, unknown>, id: string, timeout: number) {
  if (!Object.hasOwn(oliveyoungOperationKeys, path)) throw new Error(invalid);
  const payload = Buffer.from(JSON.stringify(body)).toString('base64');
  if (payload.length > 65536) throw new Error('올리브영 검색어가 너무 깁니다.');
  return `(() => {
    const set = value => { window["${id}"] = value; };
    set("waiting");
    fetch("${path}", {
      method: "POST", credentials: "omit", redirect: "error",
      headers: {"Content-Type": "application/json", Accept: "application/json", "X-Requested-With": "XMLHttpRequest"},
      body: new TextDecoder().decode(Uint8Array.from(atob("${payload}"), c => c.charCodeAt(0))),
      signal: AbortSignal.timeout(${timeout})
    }).then(async res => {
      if (res.status !== 200) return set("HTTP " + res.status);
      const data = await res.text();
      set(data.length <= 2097152 ? data : "invalid");
    }).catch(() => set("invalid"));
    return "waiting";
  })()`;
}

function parseQuery(path: string, text: string): OliveyoungApiResponse {
  if (/^HTTP \d{3}$/.test(text)) throw new Error(`올리브영 Safari 조회 실패 (${text}).`);
  let result: OliveyoungApiResponse;
  try {
    result = JSON.parse(text);
  } catch {
    throw new Error(invalid);
  }
  const schema = directRouteSpecs[oliveyoungOperationKeys[path]].response;
  if (!schema.safeParse(result).success) throw new Error(invalid);
  return result;
}

export async function readOliveyoungPage(
  page: SafariWindow,
  path: string,
  body: Record<string, unknown>,
  deadline: number,
  signal?: AbortSignal,
): Promise<OliveyoungApiResponse> {
  const left = () => remaining(deadline, signal);
  async function read(expression: string, reposition?: string) {
    const started = Date.now();
    let adjusted = false;
    while (true) {
      // 바로 앞 스크롤이 처리되기 전에 맨 아래에 닿으면 같은 위치로의 이동은 무시됩니다.
      // 목록이 멈출 때만 한 화면 위로 한 번 이동하고, 다음 확인 때 다시 아래로 내립니다.
      const adjust = reposition && !adjusted && Date.now() - started >= 1300;
      const result = await page.evaluate(adjust ? reposition : expression, left());
      left();
      if (result !== 'waiting') return result;
      if (reposition && Date.now() - started >= 3500) return null;
      if (adjust) adjusted = true;
      await delay(Math.min(200, left()));
    }
  }

  const deals = path === API.TODAY_DEALS_PAGE_PATH || path === API.TODAY_DEALS_LIST_PATH;
  if ((await read(ready(deals))) !== 'ready') throw new Error(invalid);
  if (deals) {
    buildOliveyoungHtmlPath(path, body);
    if (path === API.TODAY_DEALS_PAGE_PATH)
      return toOliveyoungHtmlResponse(path, await read(brandCards));
    const start = (Number(body.pageIdx) - 1) * 10;
    const html = await read(cards(start), start > 0 ? cards(start, true) : undefined);
    // 새 카드가 표시되지 않으면 끝을 단정하지 않습니다.
    if (html === null) return { status: 'SUCCESS', data: { html: '', truncated: true } };
    return toOliveyoungHtmlResponse(path, html);
  }

  const id = '__daiso_' + randomUUID().replaceAll('-', '');
  await page.evaluate(startQuery(path, body, id, left()), left());
  const result = await read(`window["${id}"] || "invalid"`);
  return parseQuery(path, result!);
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";

import { Icon } from "@/components/ui/Icon";
import { type FaqItem, matchFaq, VISIBLE_FAQ_ITEMS } from "@/features/support/faq";
import { useCategories } from "@/lib/api/categories";
import { askSupportChat, fetchSupportChatStatus, type SupportChatTurn } from "@/lib/api/support";
import { useT } from "@/lib/i18n/client";

/** Độ trễ giả lập "đang trả lời" để câu trả lời không bật ra ngay khi bấm. */
const REPLY_DELAY_MS = 450;
const MAX_INPUT_LENGTH = 300;
/** Số lượt gần nhất gửi kèm cho trợ lý AI để hiểu câu hỏi nối tiếp. */
const AI_HISTORY_TURNS = 4;

/** Câu trả lời: soạn sẵn (`faq`), do trợ lý AI viết (`ai`) hoặc không khớp câu nào (`none`). */
type ChatAnswer = { kind: "faq"; item: FaqItem } | { kind: "ai"; text: string } | { kind: "none" };

type ChatTurn = {
  id: number;
  question: string;
  answer: ChatAnswer;
};

const PROJECT_PATH = /(\/du-an\/[0-9a-f-]{36})/gi;

/** Văn bản của trợ lý: biến đường dẫn /du-an/<mã> thành liên kết. */
function AiText({ text, onNavigate }: { text: string; onNavigate: () => void }) {
  const t = useT();
  return (
    <p className="faq-msg-ai">
      {text.split(PROJECT_PATH).map((part, index) =>
        index % 2 === 1 ? (
          <Link key={index} href={part} onClick={onNavigate}>{t("xem dự án")}</Link>
        ) : (
          part
        ),
      )}
    </p>
  );
}

function answerText(answer: ChatAnswer): string {
  if (answer.kind === "faq") return answer.item.answer;
  if (answer.kind === "ai") return answer.text;
  return "Xin lỗi, mình chưa hiểu câu hỏi này.";
}

/** Lĩnh vực đang nhận chiến dịch; chỉ tải khi câu trả lời về lĩnh vực được hiển thị. */
function CategoryLinks({ onPick }: { onPick: () => void }) {
  const t = useT();
  const categories = useCategories();
  return (
    <ul className="faq-msg-cats">
      {categories.map((name) => (
        <li key={name}>
          <Link className="faq-chip" href={`/du-an?category=${encodeURIComponent(name)}`} onClick={onPick}>
            {t(name)}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * Hộp hỏi đáp nhanh ở góc phải dưới: chọn câu hỏi có sẵn (trả lời soạn sẵn) hoặc tự gõ câu hỏi.
 * Câu gõ tự do do trợ lý AI ở máy chủ trả lời khi đã cấu hình API key (dựa trên thông tin công khai
 * của dự án); chưa bật hoặc lỗi thì khớp từ khóa với bộ hỏi đáp ngay trong trình duyệt.
 */
export function FaqChat() {
  const t = useT();
  const pathname = usePathname();
  const panelId = useId();
  const inputId = useId();
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [aiEnabled, setAiEnabled] = useState(false);
  const aiCheckedRef = useRef(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | undefined>(undefined);
  const nextIdRef = useRef(0);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  useEffect(() => {
    if (open) inputRef.current?.focus();
    // Hỏi máy chủ một lần khi mở hộp lần đầu: có API key thì câu gõ tự do do trợ lý AI trả lời.
    if (open && !aiCheckedRef.current) {
      aiCheckedRef.current = true;
      fetchSupportChatStatus()
        .then((status) => setAiEnabled(status.enabled))
        .catch(() => setAiEnabled(false));
    }
  }, [open]);

  // Giữ tin nhắn mới nhất trong tầm nhìn.
  useEffect(() => {
    const body = bodyRef.current;
    if (body) body.scrollTop = body.scrollHeight;
  }, [turns, pending]);

  // Trang quản trị có giao diện riêng, không cần hỏi đáp cho người dùng.
  if (pathname.startsWith("/admin")) return null;

  const typing = pending !== null;

  function close() {
    setOpen(false);
    toggleRef.current?.focus();
  }

  function addTurn(question: string, answer: ChatAnswer) {
    nextIdRef.current += 1;
    const id = nextIdRef.current;
    setTurns((list) => [...list, { id, question, answer }]);
    setPending(null);
  }

  function ask(question: string, item: FaqItem | null) {
    if (typing) return;
    setShowAll(false);
    window.clearTimeout(timerRef.current);
    setPending(question);
    timerRef.current = window.setTimeout(
      () => addTurn(question, item ? { kind: "faq", item } : { kind: "none" }),
      REPLY_DELAY_MS,
    );
  }

  /** Câu gõ tự do: hỏi trợ lý AI nếu đã bật, lỗi thì quay về khớp từ khóa với bộ hỏi đáp. */
  async function askAi(question: string) {
    setShowAll(false);
    setPending(question);
    const history: SupportChatTurn[] = turns.slice(-AI_HISTORY_TURNS).flatMap((turn) => [
      { role: "user" as const, content: turn.question },
      { role: "assistant" as const, content: answerText(turn.answer) },
    ]);
    try {
      const { reply } = await askSupportChat([...history, { role: "user", content: question }], pathname);
      addTurn(question, { kind: "ai", text: reply });
    } catch {
      const item = matchFaq(question);
      addTurn(question, item ? { kind: "faq", item } : { kind: "none" });
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = draft.trim();
    if (!question || typing) return;
    setDraft("");
    if (aiEnabled) void askAi(question);
    else ask(question, matchFaq(question));
  }

  function reset() {
    window.clearTimeout(timerRef.current);
    setPending(null);
    setTurns([]);
    setDraft("");
    setShowAll(false);
    inputRef.current?.focus();
  }

  const askedIds = new Set(turns.flatMap((turn) => (turn.answer.kind === "faq" ? [turn.answer.item.id] : [])));
  // Câu chưa hỏi lên trước để hàng gợi ý luôn mở đầu bằng câu mới.
  const suggestions = [
    ...VISIBLE_FAQ_ITEMS.filter((item) => !askedIds.has(item.id)),
    ...VISIBLE_FAQ_ITEMS.filter((item) => askedIds.has(item.id)),
  ];

  return (
    <div className={open ? "faq-chat is-open" : "faq-chat"}>
      {open && (
        <div
          id={panelId}
          className="faq-chat-panel"
          role="dialog"
          aria-label={t("Hỏi đáp nhanh")}
          onKeyDown={(event) => {
            if (event.key === "Escape") close();
          }}
        >
          <header className="faq-chat-head">
            <div className="faq-chat-title">
              <strong>{t("Hỗ trợ Góp Mầm")}</strong>
              <span>{aiEnabled ? t("Trợ lý AI · có thể sai, hãy kiểm tra trên trang dự án") : t("Trả lời tự động")}</span>
            </div>
            {turns.length > 0 && (
              <button className="faq-chat-icon-btn" type="button" onClick={reset} aria-label={t("Bắt đầu lại")} title={t("Bắt đầu lại")}>
                <Icon name="chevron-left" size={18} />
              </button>
            )}
            <button className="faq-chat-icon-btn" type="button" onClick={close} aria-label={t("Đóng hộp hỏi đáp")}>
              <Icon name="x" size={18} />
            </button>
          </header>

          <div ref={bodyRef} className="faq-chat-body">
            <div className="faq-chat-log" aria-live="polite">
              <p className="faq-msg faq-msg-bot">
                {t("Xin chào! Bạn cần hỗ trợ gì? Hãy gõ câu hỏi hoặc chọn một gợi ý bên dưới.")}
              </p>
              {turns.map((turn) => (
                <div key={turn.id} className="faq-turn">
                  <p className="faq-msg faq-msg-user">{t(turn.question)}</p>
                  {turn.answer.kind === "ai" ? (
                    <div className="faq-msg faq-msg-bot">
                      <AiText text={turn.answer.text} onNavigate={() => setOpen(false)} />
                    </div>
                  ) : turn.answer.kind === "faq" ? (
                    <div className="faq-msg faq-msg-bot">
                      <p>{t(turn.answer.item.answer)}</p>
                      {turn.answer.item.showCategories && <CategoryLinks onPick={() => setOpen(false)} />}
                      {turn.answer.item.link && (
                        <Link className="faq-msg-link" href={turn.answer.item.link.href} onClick={() => setOpen(false)}>
                          {t(turn.answer.item.link.label)} <Icon name="arrow-right" size={14} />
                        </Link>
                      )}
                    </div>
                  ) : (
                    <p className="faq-msg faq-msg-bot">
                      {t("Xin lỗi, mình chưa hiểu câu hỏi này. Bạn thử diễn đạt khác, hoặc chọn một câu hỏi gợi ý bên dưới nhé.")}
                    </p>
                  )}
                </div>
              ))}
              {typing && (
                <div className="faq-turn">
                  <p className="faq-msg faq-msg-user">{pending}</p>
                  <p className="faq-msg faq-msg-bot faq-typing" aria-label={t("Đang trả lời")}>
                    <i /><i /><i />
                  </p>
                </div>
              )}
            </div>

          </div>

          <div className="faq-chat-suggest">
            <div className="faq-chat-suggest-head">
              <p className="faq-chat-label" id={`${panelId}-goi-y`}>
                {showAll ? t("Tất cả câu hỏi") : t("Gợi ý câu hỏi")}
              </p>
              <button
                className="faq-chat-more"
                type="button"
                aria-expanded={showAll}
                onClick={() => setShowAll((value) => !value)}
              >
                {showAll ? t("Thu gọn") : t("Xem tất cả ({n})", { n: VISIBLE_FAQ_ITEMS.length })}
              </button>
            </div>
            {showAll ? (
              <ul className="faq-chat-all" aria-labelledby={`${panelId}-goi-y`}>
                {VISIBLE_FAQ_ITEMS.map((item) => (
                  <li key={item.id}>
                    <button
                      className={askedIds.has(item.id) ? "faq-question is-asked" : "faq-question"}
                      type="button"
                      disabled={typing}
                      onClick={() => ask(t(item.question), item)}
                    >
                      {t(item.question)}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <ul
                className="faq-chips"
                aria-labelledby={`${panelId}-goi-y`}
                onWheel={(event) => {
                  // Chuột thường chỉ cuộn dọc: đổi sang cuộn ngang cho hàng gợi ý.
                  if (event.deltaX === 0) event.currentTarget.scrollLeft += event.deltaY;
                }}
              >
                {suggestions.map((item) => (
                  <li key={item.id}>
                    <button
                      className={askedIds.has(item.id) ? "faq-chip is-asked" : "faq-chip"}
                      type="button"
                      disabled={typing}
                      onClick={() => ask(t(item.question), item)}
                    >
                      {t(item.question)}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <form className="faq-chat-form" onSubmit={submit}>
            <label className="sr-only" htmlFor={inputId}>{t("Nhập câu hỏi")}</label>
            <input
              ref={inputRef}
              id={inputId}
              className="faq-chat-input"
              type="text"
              value={draft}
              maxLength={MAX_INPUT_LENGTH}
              autoComplete="off"
              placeholder={t("Nhập câu hỏi của bạn…")}
              onChange={(event) => setDraft(event.target.value)}
            />
            <button className="faq-chat-send" type="submit" disabled={typing || !draft.trim()} aria-label={t("Gửi câu hỏi")}>
              <Icon name="send" size={18} />
            </button>
          </form>
        </div>
      )}

      <button
        ref={toggleRef}
        className={open ? "faq-chat-toggle is-open" : "faq-chat-toggle"}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={open ? t("Đóng hộp hỏi đáp") : t("Mở hộp hỏi đáp")}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <Icon name={open ? "x" : "message"} size={24} />
      </button>
    </div>
  );
}

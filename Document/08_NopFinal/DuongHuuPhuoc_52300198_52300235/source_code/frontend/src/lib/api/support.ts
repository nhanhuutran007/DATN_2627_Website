import { api } from "@/lib/api";

/** Thông tin liên hệ hỗ trợ của Góp Mầm do quản trị viên cập nhật; trường rỗng = chưa công bố. */
export type SupportContact = {
  email: string;
  phone: string;
  address: string;
  workingHours: string;
  socialUrl: string;
  note: string;
  updatedAt: string | null;
};

export type SupportContactPayload = Partial<Omit<SupportContact, "updatedAt">>;

export function fetchSupportContact(): Promise<SupportContact> {
  return api.get<SupportContact>("/support-contact");
}

export function updateSupportContact(payload: SupportContactPayload): Promise<SupportContact> {
  return api.patch<SupportContact>("/admin/support-contact", payload);
}

/** Có ít nhất một kênh liên hệ để hiển thị. */
export function hasSupportContact(contact: SupportContact | null): contact is SupportContact {
  return Boolean(contact && (contact.email || contact.phone || contact.address || contact.socialUrl));
}

/** Một lượt hội thoại gửi cho trợ lý AI của hộp hỗ trợ. */
export type SupportChatTurn = { role: "user" | "assistant"; content: string };

export type SupportChatReply = { reply: string; campaigns: Array<{ id: string; title: string }> };

/** Trợ lý AI đã được bật trên máy chủ chưa (có API key). */
export function fetchSupportChatStatus(): Promise<{ enabled: boolean }> {
  return api.get<{ enabled: boolean }>("/support/chat/status");
}

/** Hỏi trợ lý AI; máy chủ chỉ dùng thông tin công khai của dự án để trả lời. */
export function askSupportChat(messages: SupportChatTurn[], pagePath?: string): Promise<SupportChatReply> {
  return api.post<SupportChatReply>("/support/chat", { messages, pagePath });
}

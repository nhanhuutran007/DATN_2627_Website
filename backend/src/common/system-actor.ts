/**
 * Tác nhân "hệ thống" cho thao tác kiểm duyệt do job tự chạy (vd. khóa tài khoản vì bỏ cam kết kéo theo tạm dừng
 * dự án). Không phải người dùng: không kiểm tra vai trò/xung đột lợi ích, nhật ký thao tác ghi không có `userId`.
 */
export const SYSTEM_ACTOR = Object.freeze({ system: true as const });

export type SystemActor = typeof SYSTEM_ACTOR;

export function isSystemActor(actor: object): actor is SystemActor {
  return "system" in actor && (actor as { system?: unknown }).system === true;
}

/** Id của người thực hiện, `undefined` nếu là hệ thống. */
export function actorUserId(actor: { id: string } | SystemActor): string | undefined {
  return isSystemActor(actor) ? undefined : actor.id;
}

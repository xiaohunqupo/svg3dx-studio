/**
 * Shorter toasts + dismiss control for Studio edit feedback.
 * Patches MessagePlugin theme helpers used across the app.
 */
import { isVNode } from "vue";
import { MessagePlugin } from "tdesign-vue-next";
import type { MessageInfoOptions } from "tdesign-vue-next/es/message/type";

/** Default auto-dismiss (TDesign default is 3000ms). */
export const MESSAGE_DURATION_MS = 1600;

type ThemeMethod = typeof MessagePlugin.success;
type ThemeName = "success" | "info" | "warning" | "error" | "question";
type MessageContent = NonNullable<MessageInfoOptions["content"]>;

function patchTheme(name: ThemeName): void {
  const original = MessagePlugin[name].bind(MessagePlugin) as ThemeMethod;
  MessagePlugin[name] = ((message, duration, context) => {
    if (typeof message === "string" || typeof message === "function" || isVNode(message)) {
      return original(
        {
          // isVNode narrows poorly against MessageInfoOptions; cast content.
          content: message as MessageContent,
          closeBtn: true,
          duration: duration ?? MESSAGE_DURATION_MS,
        },
        undefined,
        context
      );
    }
    if (message && typeof message === "object") {
      return original(
        {
          closeBtn: true,
          duration: MESSAGE_DURATION_MS,
          ...message,
          ...(duration !== undefined ? { duration } : {}),
        },
        undefined,
        context
      );
    }
    return original(message, duration ?? MESSAGE_DURATION_MS, context);
  }) as ThemeMethod;
}

/** Click the toast body (not just the ×) to dismiss. */
function enableClickToDismiss(): void {
  if (typeof document === "undefined") return;
  document.addEventListener(
    "click",
    (e) => {
      const el = e.target as HTMLElement | null;
      if (!el?.closest) return;
      const msg = el.closest(".t-message");
      if (!msg) return;
      // Let the built-in close control handle its own click.
      if (el.closest(".t-message__close")) return;
      const close = msg.querySelector(
        ".t-message__close"
      ) as HTMLElement | null;
      close?.click();
    },
    true
  );
}

let installed = false;

/** Apply once at app boot (before / with TDesign). */
export function installMessageDefaults(): void {
  if (installed) return;
  installed = true;
  (["success", "info", "warning", "error", "question"] as const).forEach(
    patchTheme
  );
  enableClickToDismiss();
}

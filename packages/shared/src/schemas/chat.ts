import { z } from 'zod';
import { IdSchema, safeText } from './common';

// Phase 18: chat (decided with the user 2026-12-16). One-to-one chats and one group per project.
// Text only; shown as plain text, never HTML. Who may chat with whom is checked on the server.

export const CHAT_MESSAGE_MAX = 2000;
/** Messages per page (newest first). */
export const CHAT_PAGE_SIZE = 50;

export const ChatKindSchema = z.enum(['DIRECT', 'PROJECT']);
export type ChatKind = z.infer<typeof ChatKindSchema>;

/** One entry of a chat list. */
export const ChatSummarySchema = z.object({
  id: IdSchema,
  kind: ChatKindSchema,
  /** The other person's name (DIRECT) or the project's title (PROJECT). */
  title: z.string(),
  /** DIRECT: the other person (for the owner's "All chats": the second person). */
  otherUserId: IdSchema.nullable(),
  /** The owner's "All chats": the first person of a chat they are not in. */
  subtitle: z.string().nullable(),
  projectId: IdSchema.nullable(),
  lastMessageAt: z.iso.datetime().nullable(),
  /** The start of the last message (plain text, up to 80 characters). */
  lastMessagePreview: z.string().nullable(),
  unread: z.number().int().min(0),
  /** False: read only (the rules no longer allow a message, or the owner reading others' chats). */
  canSend: z.boolean(),
  /** Why it is read only, in plain words (null when it is not). */
  readOnlyReason: z.string().nullable(),
});
export type ChatSummary = z.infer<typeof ChatSummarySchema>;

export const ChatMessageSchema = z.object({
  id: IdSchema,
  senderId: IdSchema,
  senderName: z.string(),
  body: z.string(),
  createdAt: z.iso.datetime(),
  mine: z.boolean(),
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export const ChatMessagePageSchema = z.object({
  chat: ChatSummarySchema,
  /** Oldest first. */
  messages: z.array(ChatMessageSchema),
  /**
   * The oldest message's id: pass it as `before` for older messages (an id, not a time, so two
   * messages in the same millisecond are never skipped). Null at the start of the chat.
   */
  nextBefore: IdSchema.nullable(),
});
export type ChatMessagePage = z.infer<typeof ChatMessagePageSchema>;

/** Someone the user may start a one-to-one chat with, or a project group they may open. */
export const ChatContactSchema = z.object({
  userId: IdSchema,
  name: z.string(),
  /** "Owner", "Sub-admin", a job role, or null. */
  label: z.string().nullable(),
});
export type ChatContact = z.infer<typeof ChatContactSchema>;

export const ChatContactsSchema = z.object({
  people: z.array(ChatContactSchema),
  projects: z.array(z.object({ projectId: IdSchema, title: z.string() })),
});
export type ChatContacts = z.infer<typeof ChatContactsSchema>;

export const ChatDirectBodySchema = z.object({ userId: IdSchema }).strict();
export type ChatDirectBody = z.infer<typeof ChatDirectBodySchema>;

export const ChatProjectBodySchema = z.object({ projectId: IdSchema }).strict();
export type ChatProjectBody = z.infer<typeof ChatProjectBodySchema>;

export const ChatSendBodySchema = z.object({ body: safeText(1, CHAT_MESSAGE_MAX) }).strict();
export type ChatSendBody = z.infer<typeof ChatSendBodySchema>;

export const ChatMessagesQuerySchema = z.object({ before: IdSchema.optional() }).strict();
export type ChatMessagesQuery = z.infer<typeof ChatMessagesQuerySchema>;

export const ChatUnreadSchema = z.object({ count: z.number().int().min(0) });
export type ChatUnread = z.infer<typeof ChatUnreadSchema>;

/** Socket event: a new message in a chat the receiver can see. Ids only, never the text. */
export const ChatMessageEventSchema = z.object({
  chatId: IdSchema,
  senderId: IdSchema,
  at: z.iso.datetime(),
});

/** Socket event (2026-12-16): the owner deleted a chat; pages showing it refresh. */
export const ChatDeletedEventSchema = z.object({ chatId: IdSchema, at: z.iso.datetime() });

/** "Rahul: hello" for the list (whitespace folded, at most 80 characters). */
export function chatPreview(body: string): string {
  const flat = body.replace(/\s+/g, ' ').trim();
  return flat.length > 80 ? `${flat.slice(0, 79)}…` : flat;
}

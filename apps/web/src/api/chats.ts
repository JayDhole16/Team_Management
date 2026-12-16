import {
  ChatContactsSchema,
  ChatMessagePageSchema,
  ChatSummarySchema,
  ChatUnreadSchema,
  type ChatContacts,
  type ChatMessagePage,
  type ChatSummary,
  type ChatUnread,
} from '@lk/shared';
import { z } from 'zod';
import { apiDelete, apiGet, apiPost } from './client';
import { toQuery } from './query';

// Phase 18: chat. Every query key starts with 'chats' so one socket event refreshes them all.
export const CHATS_KEY = ['chats'] as const;

export const listChats = (): Promise<ChatSummary[]> => apiGet('/chats', z.array(ChatSummarySchema));

/** Owner only: every chat with a message, also those between employees (read only). */
export const listAllChats = (): Promise<ChatSummary[]> =>
  apiGet('/chats/all', z.array(ChatSummarySchema));

export const fetchChatUnread = (): Promise<ChatUnread> =>
  apiGet('/chats/unread-count', ChatUnreadSchema);

export const fetchChatContacts = (): Promise<ChatContacts> =>
  apiGet('/chats/contacts', ChatContactsSchema);

export const openDirectChat = (userId: string): Promise<ChatSummary> =>
  apiPost('/chats/direct', ChatSummarySchema, { userId });

export const openProjectChat = (projectId: string): Promise<ChatSummary> =>
  apiPost('/chats/project', ChatSummarySchema, { projectId });

export const fetchChatMessages = (chatId: string, before?: string): Promise<ChatMessagePage> =>
  apiGet(
    `/chats/${encodeURIComponent(chatId)}/messages${toQuery({ before })}`,
    ChatMessagePageSchema,
  );

export const sendChatMessage = (chatId: string, body: string) =>
  apiPost(
    `/chats/${encodeURIComponent(chatId)}/messages`,
    z.object({ id: z.string(), createdAt: z.string() }),
    {
      body,
    },
  );

export const markChatRead = (chatId: string): Promise<ChatUnread> =>
  apiPost(`/chats/${encodeURIComponent(chatId)}/read`, ChatUnreadSchema, {});

/** Owner only: deletes the chat and every message in it, for everyone. Cannot be undone. */
export const deleteChat = (chatId: string): Promise<{ messagesDeleted: number }> =>
  apiDelete(
    `/chats/${encodeURIComponent(chatId)}`,
    z.object({ messagesDeleted: z.number().int().nonnegative() }),
  );

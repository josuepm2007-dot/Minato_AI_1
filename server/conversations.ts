import type { Conversation, StoredMessage } from './types.ts';

export const DEFAULT_CONVERSATION_TITLE = 'Nueva conversación';

function normalizeUid(ownerUid?: string): string {
  const clean = ownerUid?.trim();
  return clean || 'local';
}

function matchesOwner(itemUid: string | undefined, ownerUid?: string): boolean {
  return normalizeUid(itemUid) === normalizeUid(ownerUid);
}

export class ConversationStore {
  private conversations = new Map<number, Conversation>();
  private messages: StoredMessage[] = [];
  private nextConvId = 1;
  private nextMsgId = 1;

  constructor() {
    this.ensureDefaultConversation();
  }

  ensureDefaultConversation(ownerUid = 'local'): number {
    const existing = this.listConversations(ownerUid);
    if (existing.length > 0) {
      return existing[0].id;
    }
    const created = this.createConversation(DEFAULT_CONVERSATION_TITLE, ownerUid);
    return created.id;
  }

  listConversations(ownerUid = 'local'): Conversation[] {
    const counts = new Map<number, number>();
    for (const msg of this.messages) {
      counts.set(msg.conversation_id, (counts.get(msg.conversation_id) || 0) + 1);
    }
    return Array.from(this.conversations.values())
      .filter((c) => matchesOwner(c.ownerUid, ownerUid))
      .map((c) => ({ ...c, message_count: counts.get(c.id) || 0 }))
      .sort((a, b) => {
        if (b.updated_at !== a.updated_at) {
          return b.updated_at.localeCompare(a.updated_at);
        }
        return b.id - a.id;
      });
  }

  getConversation(id: number, ownerUid?: string): Conversation | null {
    const conv = this.conversations.get(id);
    if (!conv) return null;
    if (ownerUid !== undefined && !matchesOwner(conv.ownerUid, ownerUid)) {
      return null;
    }
    const count = this.messages.filter((m) => m.conversation_id === id).length;
    return { ...conv, message_count: count };
  }

  createConversation(title?: string, ownerUid = 'local'): Conversation {
    const cleanTitle = (title || DEFAULT_CONVERSATION_TITLE).trim();
    if (!cleanTitle) {
      throw new Error('El título de la conversación no puede estar vacío.');
    }
    const now = new Date().toISOString();
    const conv: Conversation = {
      id: this.nextConvId++,
      ownerUid: normalizeUid(ownerUid),
      title: cleanTitle,
      created_at: now,
      updated_at: now,
      message_count: 0,
    };
    this.conversations.set(conv.id, conv);
    return { ...conv };
  }

  renameConversation(id: number, newTitle: string, ownerUid?: string): boolean {
    const cleanTitle = (newTitle || '').trim();
    if (!cleanTitle) {
      throw new Error('El título de la conversación no puede estar vacío.');
    }
    const conv = this.conversations.get(id);
    if (!conv || (ownerUid !== undefined && !matchesOwner(conv.ownerUid, ownerUid))) {
      throw new Error('Conversación no encontrada.');
    }
    conv.title = cleanTitle;
    conv.updated_at = new Date().toISOString();
    return true;
  }

  deleteConversation(id: number, ownerUid?: string): number {
    const conv = this.conversations.get(id);
    if (!conv || (ownerUid !== undefined && !matchesOwner(conv.ownerUid, ownerUid))) {
      throw new Error('Conversación no encontrada.');
    }
    const resolvedUid = normalizeUid(ownerUid || conv.ownerUid);
    this.conversations.delete(id);
    this.messages = this.messages.filter((m) => m.conversation_id !== id);
    return this.ensureDefaultConversation(resolvedUid);
  }

  addMessage(
    conversationId: number,
    role: 'user' | 'assistant',
    content: string,
    provider = '',
    model = '',
    attachments?: StoredMessage['attachments'],
    ownerUid?: string
  ): StoredMessage {
    const conv = this.conversations.get(conversationId);
    if (!conv || (ownerUid !== undefined && !matchesOwner(conv.ownerUid, ownerUid))) {
      throw new Error('Conversación no encontrada.');
    }
    const now = new Date().toISOString();
    const msg: StoredMessage = {
      id: this.nextMsgId++,
      conversation_id: conversationId,
      ownerUid: conv.ownerUid || normalizeUid(ownerUid),
      role,
      content,
      provider,
      model,
      created_at: now,
      ...(attachments && attachments.length > 0 ? { attachments } : {}),
    };
    this.messages.push(msg);

    if (role === 'user' && conv.title === DEFAULT_CONVERSATION_TITLE) {
      const baseTitle =
        content.trim() ||
        (attachments?.[0]?.filename
          ? `Archivo: ${attachments[0].filename}`
          : '');
      const firstLine = baseTitle.split(/\s+/).join(' ').trim();
      if (firstLine) {
        conv.title =
          firstLine.slice(0, 45) + (firstLine.length > 45 ? '...' : '');
      }
    }
    conv.updated_at = now;
    return msg;
  }

  getMessages(conversationId: number, limit?: number, ownerUid?: string): StoredMessage[] {
    if (ownerUid !== undefined) {
      const conv = this.conversations.get(conversationId);
      if (!conv || !matchesOwner(conv.ownerUid, ownerUid)) return [];
    }
    const filtered = this.messages.filter(
      (m) => m.conversation_id === conversationId
    );
    if (limit !== undefined && limit > 0) {
      return filtered.slice(-limit);
    }
    return filtered;
  }

  getContextMessages(
    conversationId: number,
    limit = 20,
    ownerUid?: string
  ): Array<{ role: 'user' | 'assistant'; content: string }> {
    return this.getMessages(conversationId, limit, ownerUid).map((m) => {
      if (!m.attachments || m.attachments.length === 0) {
        return { role: m.role, content: m.content };
      }
      const attachNote = m.attachments
        .map(
          (a) =>
            `[Archivo previo: ${a.filename} (${a.formatName}, ${a.validationStatus})]\n${a.extractedPreview}`
        )
        .join('\n\n');
      return {
        role: m.role,
        content: `${m.content}\n\n${attachNote}`,
      };
    });
  }
}

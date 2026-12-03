// Types for the Cahier plugin API, version 1. Reference this file from your plugin for autocompletion:
//   /// <reference path="api.d.ts" />
// See api.md for what each call does and which permission it needs.

interface CahierNoteInfo {
  id: number;
  title: string;
  folderId: number;
  tags: string[];
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
  deleted: boolean;
  readOnly: boolean;
  source: string | null;
  snippet: string;
}

interface CahierNote extends CahierNoteInfo {
  html: string;
  text: string;
}

type CahierContent = { html: string } | { markdown: string } | { text: string };

type CahierBlockView = { html: string } | { svg: string } | { text: string };

interface CahierFetchResponse {
  status: number;
  headers: Record<string, string>;
  text?: string;
  base64?: string;
}

interface CahierPickedFile {
  name: string;
  size: number;
  text?: string;
  base64?: string;
}

interface Cahier {
  readonly apiVersion: 1;
  readonly plugin: string;
  commands: {
    register(id: string, fn: (ctx: { noteId: number | null }) => unknown | Promise<unknown>): void;
  };
  blocks: {
    register(type: string, impl: {
      render(src: string, ctx: { src: string; type: string }): CahierBlockView | Promise<CahierBlockView>;
      edit?(src: string): string | null | Promise<string | null>;
    }): void;
  };
  on(event: 'noteOpened' | 'noteSaved', fn: (data: { id: number }) => void): void;
  on(event: 'appReady' | string, fn: (data: unknown) => void): void;
  ui: {
    toast(text: string): Promise<true>;
    prompt(title: string, value?: string, options?: { multiline?: boolean; okLabel?: string; message?: string }): Promise<string | null>;
    confirm(title: string, message?: string, okLabel?: string): Promise<boolean>;
  };
  editor: {
    noteId(): Promise<number | null>;
    getText(): Promise<string>;
    getSelection(): Promise<string>;
    insertText(text: string): Promise<true>;
    insertHtml(html: string): Promise<true>;
    insertBlock(type: string, src: string, fallback?: string): Promise<true>;
  };
  notes: {
    list(): Promise<CahierNoteInfo[]>;
    get(id: number): Promise<CahierNote>;
    search(query: string): Promise<CahierNoteInfo[]>;
    create(note: CahierContent & { title?: string; folderId?: number; createdAt?: number; updatedAt?: number }): Promise<number>;
    update(id: number, note: CahierContent): Promise<true>;
  };
  storage: {
    get<T = unknown>(key: string): Promise<T | null>;
    set(key: string, value: unknown): Promise<null>;
    delete(key: string): Promise<null>;
  };
  settings: {
    get<T = string | number | boolean>(key: string): Promise<T | null>;
  };
  net: {
    fetch(url: string, options?: { method?: string; headers?: Record<string, string>; body?: string }): Promise<CahierFetchResponse>;
  };
  notify(title: string, body?: string): Promise<null>;
  files: {
    pick(options?: { title?: string }): Promise<CahierPickedFile[]>;
    pickFolder(options?: { title?: string }): Promise<{ name: string; files: (CahierPickedFile & { path: string; modified: number })[] } | null>;
  };
  folders: {
    list(): Promise<{ id: number; name: string; parentId: number | null }[]>;
    create(name: string, parentId?: number | null): Promise<number>;
  };
  clipboard: {
    writeText(text: string): Promise<true>;
  };
  native: {
    call<T = unknown>(method: string, ...args: unknown[]): Promise<T>;
  };
}

declare const cahier: Cahier;

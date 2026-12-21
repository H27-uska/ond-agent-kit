export declare const VERSION = '1.0.0';

export declare class UniversalBackendError extends Error {
  code: string;
  message: string;
  details: any;
  constructor(code: string, message: string, details?: any);
}

export interface ClientOptions {
  baseUrl?: string;
  apiKey?: string;
  token?: string;
  timeout?: number;
  onRequest?: (info: { method: string; url: string; headers: Record<string, string>; body: any }) => void;
  onResponse?: (info: { status: number; headers: any; data: any }) => void;
  onError?: (error: UniversalBackendError) => void;
  onUnauthorized?: () => void;
}

export interface UserInfo {
  id: string;
  username: string;
  role: string;
  createdAt?: string;
}

export interface LoginResponse {
  success: boolean;
  token: string;
  refreshToken: string;
  user: UserInfo;
}

export interface AuthModule {
  login(username: string, password: string): Promise<LoginResponse>;
  register(username: string, password: string): Promise<{ success: boolean }>;
  logout(): Promise<{ success: boolean }>;
  refreshToken(): Promise<LoginResponse>;
  getCurrentUser(): Promise<UserInfo>;
  getCachedUser(): UserInfo | null;
  isLoggedIn(): boolean;
}

export interface TableInfo {
  id: string;
  code: string;
  name: string;
  description?: string;
  fields?: any[];
  recordCount?: number;
  createdAt?: string;
}

export interface TablesModule {
  list(params?: { page?: number; pageSize?: number }): Promise<{ items: TableInfo[]; total: number }>;
  create(data: { code: string; name: string; fields?: any[]; description?: string }): Promise<TableInfo>;
  get(id: string): Promise<TableInfo>;
  update(id: string, data: Partial<TableInfo>): Promise<TableInfo>;
  delete(id: string): Promise<{ success: boolean }>;
}

export interface RecordListParams {
  page?: number;
  pageSize?: number;
  filter?: any;
  sort?: Array<{ field: string; order: 'asc' | 'desc' }>;
}

export interface RecordsClient {
  list(params?: RecordListParams): Promise<{ items: any[]; total: number; page: number; pageSize: number }>;
  get(id: string): Promise<any>;
  create(data: any): Promise<any>;
  update(id: string, data: any): Promise<any>;
  delete(id: string): Promise<{ success: boolean }>;
  restore(id: string): Promise<{ success: boolean }>;
  batchCreate(records: any[]): Promise<{ items: any[] }>;
  batchUpdate(records: Array<{ id: string; data: any }>): Promise<{ items: any[] }>;
  batchDelete(ids: string[]): Promise<{ success: boolean }>;
  query(params?: RecordListParams & { filter?: any }): Promise<{ items: any[]; total: number }>;
  aggregate(params?: { groupBy?: string[]; agg?: any }): Promise<any>;
}

export interface CloudFunctionInfo {
  id: string;
  code: string;
  name: string;
  description?: string;
  language?: string;
  createdAt?: string;
}

export interface FunctionsModule {
  list(params?: { page?: number; pageSize?: number }): Promise<{ items: CloudFunctionInfo[]; total: number }>;
  create(data: { code: string; name: string; code_content?: string; language?: string }): Promise<CloudFunctionInfo>;
  get(code: string): Promise<CloudFunctionInfo>;
  update(code: string, data: Partial<CloudFunctionInfo> & { code_content?: string }): Promise<CloudFunctionInfo>;
  delete(code: string): Promise<{ success: boolean }>;
  invoke(code: string, input?: any): Promise<{ result: any }>;
  invokeAsync(code: string, input?: any): Promise<{ jobId: string; runId: string }>;
  getJob(runId: string): Promise<{ id: string; status: string; result?: any; error?: string }>;
  listRuns(code: string, params?: { page?: number; pageSize?: number }): Promise<{ items: any[]; total: number }>;
}

export interface FileInfo {
  id: string;
  name: string;
  size: number;
  type: string;
  url?: string;
  createdAt?: string;
}

export interface UploadOptions {
  onProgress?: (percent: number) => void;
}

export interface FilesModule {
  list(params?: { page?: number; pageSize?: number; folderId?: string }): Promise<{ items: FileInfo[]; total: number }>;
  get(id: string): Promise<FileInfo>;
  getUrl(id: string): Promise<{ url: string }>;
  upload(file: File | Blob, options?: UploadOptions): Promise<FileInfo>;
  download(id: string): Promise<any>;
  rename(id: string, name: string): Promise<FileInfo>;
  move(id: string, folderId: string): Promise<{ success: boolean }>;
  delete(id: string): Promise<{ success: boolean }>;
}

export interface ApiKeyInfo {
  id: string;
  name: string;
  key?: string;
  status: string;
  createdAt?: string;
  expiresAt?: string;
}

export interface ApiKeysModule {
  list(params?: { page?: number; pageSize?: number }): Promise<{ items: ApiKeyInfo[]; total: number }>;
  create(data: { name: string; scopes?: string[]; expiresAt?: string }): Promise<ApiKeyInfo>;
  get(id: string): Promise<ApiKeyInfo>;
  update(id: string, data: Partial<ApiKeyInfo>): Promise<ApiKeyInfo>;
  delete(id: string): Promise<{ success: boolean }>;
}

export interface UniversalBackendClient {
  version: string;
  request: <T = any>(method: string, path: string, options?: { query?: any; body?: any; headers?: Record<string, string> }) => Promise<T>;
  auth: AuthModule;
  tables: TablesModule;
  records: (tableCode: string) => RecordsClient;
  functions: FunctionsModule;
  files: FilesModule;
  apiKeys: ApiKeysModule;
  plugins: PluginsModule;
}

export interface PluginInfo {
  code: string;
  name: string;
  version: string;
  icon: string;
  category: string;
  description: string;
  actions: { code: string; name: string; params?: string[] }[];
}

export interface PluginsModule {
  list(): Promise<PluginInfo[]>;
  invoke(code: string, action: string, params?: Record<string, any>): Promise<any>;
  ai: AiPluginShortcut;
  music: MusicPluginShortcut;
}

export interface AiPluginShortcut {
  chat(messages: { role: string; content: string }[], options?: { stream?: boolean; model?: string; temperature?: number; max_tokens?: number }): Promise<any>;
  image(prompt: string, options?: { width?: number; height?: number; model?: string }): Promise<any>;
}

export interface MusicPluginShortcut {
  search(keyword: string, options?: { source?: string; limit?: number }): Promise<any>;
  url(id: string, options?: { source?: string }): Promise<any>;
}

export declare function createClient(options?: ClientOptions): UniversalBackendClient;

declare const _default: { createClient: typeof createClient; VERSION: typeof VERSION };
export default _default;

declare global {
  interface Window {
    UniversalBackend: {
      createClient: typeof createClient;
      UniversalBackendError: typeof UniversalBackendError;
      VERSION: typeof VERSION;
    };
  }
}

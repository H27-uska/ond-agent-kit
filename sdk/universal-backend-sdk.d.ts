/**
 * UniversalBackend SDK TypeScript 类型定义
 * @version 1.0.0
 */

export interface RetryConfig {
  max?: number;
  delay?: number;
}

export interface UniversalBackendOptions {
  baseURL: string;
  apiKey?: string;
  token?: string;
  retry?: RetryConfig;
  timeout?: number;
}

export interface ListParams {
  page?: number;
  pageSize?: number;
  keyword?: string;
  includeDeleted?: boolean;
  include?: string;
}

export interface ListResponse<T = any> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CountResponse {
  count: number;
}

export interface DeleteOptions {
  permanent?: boolean;
}

export interface ShareOptions {
  perm?: 'read' | 'write';
  expiresIn?: number;
}

export interface ShareResult {
  token: string;
  url: string;
  expiresAt: string;
}

export interface QueryParams {
  filter?: any;
  sort?: any;
  groupBy?: string | string[];
  page?: number;
  pageSize?: number;
  limit?: number;
}

export interface ExportOptions {
  filter?: Record<string, any>;
  sort?: Record<string, 'asc' | 'desc'>;
  fields?: string[];
}

export interface UploadResult {
  id: string;
  url: string;
  name: string;
  size: number;
  /** 服务端 upload 接口的原始返回 */
  raw?: any;
}

export interface UploadOptions {
  /** 文件名（Node 下传 Buffer 时用） */
  fileName?: string;
  /** MIME 类型，默认按文件名推断或 application/octet-stream */
  fileType?: string;
  /** 浏览器端保留字段（当前两步上传不回调进度） */
  onProgress?: (percent: number) => void;
}

export interface LoginResult {
  token: string;
  refreshToken?: string;
  user?: any;
}

export class UniversalBackendError extends Error {
  name: string;
  code: string;
  message: string;
  status: number;
  details: any;
  requestId: string | null;
  constructor(code?: string, message?: string, status?: number, details?: any, requestId?: string);
}

export class TableClient {
  private _ub: UniversalBackend;
  private _code: string;
  private _basePath: string;
  constructor(ub: UniversalBackend, tableCode: string);
  list(params?: ListParams): Promise<ListResponse>;
  get(id: string): Promise<any>;
  create(data: Record<string, any>): Promise<any>;
  update(id: string, data: Record<string, any>): Promise<any>;
  delete(id: string, options?: DeleteOptions): Promise<{ success: boolean }>;
  /** @deprecated 未在公开接入指南承诺，保留仅为兼容旧调用 */
  restore(id: string): Promise<any>;
  count(params?: ListParams): Promise<CountResponse>;
  /** @deprecated 未在公开接入指南承诺，保留仅为兼容旧调用 */
  query(params?: QueryParams): Promise<any>;
  /** @deprecated 未在公开接入指南承诺，保留仅为兼容旧调用 */
  bulkCreate(records: Record<string, any>[]): Promise<any>;
  /** @deprecated 未在公开接入指南承诺，保留仅为兼容旧调用 */
  bulkUpdate(records: Array<{ id: string; data: Record<string, any> }>): Promise<any>;
  /** @deprecated 未在公开接入指南承诺，保留仅为兼容旧调用 */
  bulkDelete(ids: string[]): Promise<any>;
  /** @deprecated 未在公开接入指南承诺，保留仅为兼容旧调用 */
  exportCSV(options?: ExportOptions): Promise<Blob | Buffer | string>;
  /** @deprecated 未在公开接入指南承诺，保留仅为兼容旧调用 */
  createShare(options?: ShareOptions): Promise<ShareResult>;
  /** @deprecated 未在公开接入指南承诺，保留仅为兼容旧调用 */
  revokeShare(token: string): Promise<{ success: boolean }>;
}

export class AuthClient {
  private _ub: UniversalBackend;
  constructor(ub: UniversalBackend);
  register(username: string, password: string): Promise<any>;
  login(username: string, password: string): Promise<LoginResult>;
  adminLogin(password: string): Promise<LoginResult>;
  logout(): Promise<{ success: boolean }>;
  getProfile(): Promise<any>;
  changePassword(oldPassword: string, newPassword: string): Promise<any>;
  refreshToken(): Promise<LoginResult>;
  isLoggedIn(): boolean;
}

export class FileClient {
  private _ub: UniversalBackend;
  constructor(ub: UniversalBackend);
  upload(file: File | any, options?: UploadOptions): Promise<UploadResult>;
  uploadMultiple(files: File[] | any[], options?: UploadOptions): Promise<UploadResult[]>;
  list(params?: { page?: number; pageSize?: number; folderId?: string }): Promise<ListResponse>;
  get(id: string): Promise<any>;
  delete(id: string): Promise<{ success: boolean }>;
}

export type EventName = 'error' | 'unauthorized' | 'request' | 'response';

export class UniversalBackend {
  readonly version: string;
  readonly auth: AuthClient;
  readonly files: FileClient;

  constructor(options: UniversalBackendOptions);

  table(tableCode: string): TableClient;

  invoke(code: string, input?: any): Promise<any>;
  invokeAsync(code: string, input?: any): Promise<{ runId: string; status: string }>;

  on(event: 'error', handler: (err: UniversalBackendError) => void): this;
  on(event: 'unauthorized', handler: (err: UniversalBackendError) => void): this;
  on(event: string, handler: (...args: any[]) => void): this;

  off(event: string, handler: (...args: any[]) => void): this;
}

export { UniversalBackend as UB };

export function createClient(options: UniversalBackendOptions): UniversalBackend;

export const VERSION: string;

export default UniversalBackend;

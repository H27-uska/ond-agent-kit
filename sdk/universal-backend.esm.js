export const VERSION = '1.0.0';
const DEFAULT_TIMEOUT = 10000;
const MAX_RETRIES = 2;
const STORAGE_KEY_TOKEN = 'ub_token';
const STORAGE_KEY_REFRESH_TOKEN = 'ub_refresh_token';
const STORAGE_KEY_USER = 'ub_user';

function getCookie(name) {
  if (typeof document === 'undefined') return '';
  const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
  return match ? decodeURIComponent(match[2]) : '';
}

function getLocalStorage(key) {
  try { return localStorage.getItem(key); } catch (e) { return null; }
}

function setLocalStorage(key, value) {
  try { localStorage.setItem(key, value); } catch (e) {}
}

function removeLocalStorage(key) {
  try { localStorage.removeItem(key); } catch (e) {}
}

export class UniversalBackendError extends Error {
  constructor(code, message, details) {
    super(message || 'Unknown error');
    this.name = 'UniversalBackendError';
    this.code = code || 'UNKNOWN_ERROR';
    this.details = details || null;
  }
}

export function createClient(options = {}) {
  const baseUrl = options.baseUrl || '';
  const apiKey = options.apiKey || '';
  const token = options.token || '';
  const timeout = options.timeout || DEFAULT_TIMEOUT;
  const onRequest = options.onRequest || null;
  const onResponse = options.onResponse || null;
  const onError = options.onError || null;
  const onUnauthorized = options.onUnauthorized || null;

  if (token) setLocalStorage(STORAGE_KEY_TOKEN, token);

  const base = baseUrl.replace(/\/$/, '');
  let isRefreshing = false;
  let refreshPromise = null;

  function getToken() { return getLocalStorage(STORAGE_KEY_TOKEN) || ''; }

  function setToken(t, refreshT) {
    if (t) setLocalStorage(STORAGE_KEY_TOKEN, t);
    if (refreshT !== undefined) setLocalStorage(STORAGE_KEY_REFRESH_TOKEN, refreshT);
  }

  function clearAuth() {
    removeLocalStorage(STORAGE_KEY_TOKEN);
    removeLocalStorage(STORAGE_KEY_REFRESH_TOKEN);
    removeLocalStorage(STORAGE_KEY_USER);
  }

  function buildUrl(path, query) {
    let url = base + (path.charAt(0) === '/' ? path : '/api/' + path);
    if (query && Object.keys(query).length > 0) {
      const params = [];
      Object.keys(query).forEach((key) => {
        const val = query[key];
        if (val === undefined || val === null) return;
        if (Array.isArray(val)) {
          val.forEach((v) => {
            params.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(v)));
          });
        } else {
          params.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(val)));
        }
      });
      if (params.length > 0) {
        url += (url.indexOf('?') === -1 ? '?' : '&') + params.join('&');
      }
    }
    return url;
  }

  function buildHeaders(extra) {
    const headers = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    };
    if (apiKey) headers['X-API-Key'] = apiKey;
    const t = getToken();
    if (t) headers['Authorization'] = 'Bearer ' + t;
    const csrf = getCookie('suda-csrf-token');
    if (csrf) headers['X-Suda-CSRF-Token'] = csrf;
    if (extra) Object.keys(extra).forEach((k) => { headers[k] = extra[k]; });
    return headers;
  }

  function request(method, path, options = {}) {
    const query = options.query || null;
    const body = options.body !== undefined ? options.body : null;
    let headers = buildHeaders(options.headers);
    const url = buildUrl(path, query);

    if (typeof onRequest === 'function') {
      try { onRequest({ method, url, headers, body }); } catch (e) {}
    }

    let retryCount = 0;

    function attempt() {
      return new Promise((resolve, reject) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeout);

        const fetchOptions = {
          method,
          headers,
          signal: controller.signal,
          credentials: 'include',
        };
        if (body !== null && method !== 'GET' && method !== 'HEAD') {
          fetchOptions.body = typeof body === 'string' ? body : JSON.stringify(body);
        }

        fetch(url, fetchOptions)
          .then((response) => {
            clearTimeout(timer);

            if (response.status === 401 && !options._skipRefresh && !isRefreshing) {
              const rt = getLocalStorage(STORAGE_KEY_REFRESH_TOKEN);
              if (rt) {
                isRefreshing = true;
                refreshPromise = _refreshTokenInternal(rt)
                  .then((result) => {
                    isRefreshing = false;
                    if (result && result.token) {
                      headers['Authorization'] = 'Bearer ' + result.token;
                      return attempt();
                    }
                    throw new UniversalBackendError('UNAUTHORIZED', 'Token refresh failed');
                  })
                  .catch(() => {
                    isRefreshing = false;
                    clearAuth();
                    if (typeof onUnauthorized === 'function') {
                      try { onUnauthorized(); } catch (e) {}
                    }
                    throw new UniversalBackendError('UNAUTHORIZED', 'Unauthorized');
                  });
                return refreshPromise;
              }
              clearAuth();
              if (typeof onUnauthorized === 'function') {
                try { onUnauthorized(); } catch (e) {}
              }
              throw new UniversalBackendError('UNAUTHORIZED', 'Unauthorized');
            }

            if (response.status === 401 && isRefreshing && refreshPromise) {
              return refreshPromise.then(() => {
                headers['Authorization'] = 'Bearer ' + getToken();
                return attempt();
              });
            }

            const contentType = response.headers.get('content-type') || '';
            const isJson = contentType.indexOf('application/json') !== -1;

            return response.text().then((text) => {
              let data = text;
              if (isJson && text) {
                try { data = JSON.parse(text); } catch (e) {}
              }

              if (typeof onResponse === 'function') {
                try { onResponse({ status: response.status, headers: response.headers, data }); } catch (e) {}
              }

              if (response.ok) {
                resolve(data);
              } else {
                let errMsg = 'Request failed';
                let errCode = 'REQUEST_FAILED';
                let errDetails = null;
                if (data && typeof data === 'object') {
                  errMsg = data.message || data.error || errMsg;
                  errCode = data.code || errCode;
                  errDetails = data.details || data;
                } else {
                  errMsg = data || errMsg;
                }
                throw new UniversalBackendError(errCode, errMsg, errDetails);
              }
            });
          })
          .catch((err) => {
            clearTimeout(timer);

            if (err instanceof UniversalBackendError) {
              if (typeof onError === 'function') {
                try { onError(err); } catch (e) {}
              }
              reject(err);
              return;
            }

            const isNetworkError = err.name === 'TypeError' || err.message === 'Failed to fetch';
            const isAbort = err.name === 'AbortError';

            if (isNetworkError && retryCount < MAX_RETRIES && !options._isRetry) {
              retryCount++;
              const delay = Math.pow(2, retryCount) * 1000;
              setTimeout(() => { attempt().then(resolve).catch(reject); }, delay);
              return;
            }

            const ubErr = new UniversalBackendError(
              isAbort ? 'TIMEOUT' : 'NETWORK_ERROR',
              isAbort ? 'Request timeout' : err.message || 'Network error',
              null
            );
            if (typeof onError === 'function') {
              try { onError(ubErr); } catch (e) {}
            }
            reject(ubErr);
          });
      });
    }

    return attempt();
  }

  function _refreshTokenInternal(refreshTokenValue) {
    return request('POST', 'auth/refresh', {
      body: { refreshToken: refreshTokenValue },
      _skipRefresh: true,
    }).then((res) => {
      if (res && res.token) {
        setToken(res.token, res.refreshToken);
        if (res.user) setLocalStorage(STORAGE_KEY_USER, JSON.stringify(res.user));
      }
      return res;
    });
  }

  const auth = {
    login(username, password) {
      return request('POST', 'auth/login', { body: { username, password } })
        .then((res) => {
          if (res.token) setToken(res.token, res.refreshToken);
          if (res.user) setLocalStorage(STORAGE_KEY_USER, JSON.stringify(res.user));
          return res;
        });
    },

    register(username, password) {
      return request('POST', 'auth/register', { body: { username, password } });
    },

    logout() {
      return request('POST', 'auth/logout', {})
        .catch(() => {})
        .then(() => { clearAuth(); return { success: true }; });
    },

    refreshToken() {
      const rt = getLocalStorage(STORAGE_KEY_REFRESH_TOKEN);
      if (!rt) {
        return Promise.reject(new UniversalBackendError('NO_REFRESH_TOKEN', 'No refresh token available'));
      }
      return _refreshTokenInternal(rt);
    },

    getCurrentUser() {
      return request('GET', 'auth/profile', {}).then((res) => {
        setLocalStorage(STORAGE_KEY_USER, JSON.stringify(res));
        return res;
      });
    },

    getCachedUser() {
      const cached = getLocalStorage(STORAGE_KEY_USER);
      if (cached) { try { return JSON.parse(cached); } catch (e) {} }
      return null;
    },

    isLoggedIn() { return !!getToken(); },
  };

  const tables = {
    list(params) { return request('GET', 'user/tables', { query: params || {} }); },
    create(data) { return request('POST', 'user/tables', { body: data }); },
    get(id) { return request('GET', 'user/tables/' + id, {}); },
    update(id, data) { return request('PATCH', 'user/tables/' + id, { body: data }); },
    delete(id) { return request('DELETE', 'user/tables/' + id, {}); },
  };

  function createRecordsClient(tableCode) {
    if (!tableCode) throw new UniversalBackendError('INVALID_ARGUMENT', 'tableCode is required');
    const basePath = 'tables/' + tableCode + '/records';

    return {
      list(params) { return request('GET', basePath, { query: params || {} }); },
      get(id) { return request('GET', basePath + '/' + id, {}); },
      create(data) { return request('POST', basePath, { body: data }); },
      update(id, data) { return request('PATCH', basePath + '/' + id, { body: data }); },
      delete(id) { return request('DELETE', basePath + '/' + id, {}); },
      restore(id) { return request('POST', basePath + '/' + id + '/restore', {}); },
      batchCreate(records) {
        return request('POST', basePath + '/batch', { body: { action: 'create', records } });
      },
      batchUpdate(records) {
        return request('POST', basePath + '/batch', { body: { action: 'update', records } });
      },
      batchDelete(ids) {
        return request('POST', basePath + '/batch', { body: { action: 'delete', ids } });
      },
      query(params) { return request('POST', basePath + '/query', { body: params || {} }); },
      aggregate(params) { return request('POST', basePath + '/aggregate', { body: params || {} }); },
    };
  }

  const functions = {
    list(params) { return request('GET', 'functions', { query: params || {} }); },
    create(data) { return request('POST', 'functions', { body: data }); },
    get(code) { return request('GET', 'functions/' + code, {}); },
    update(code, data) { return request('PATCH', 'functions/' + code, { body: data }); },
    delete(code) { return request('DELETE', 'functions/' + code, {}); },
    invoke(code, input) {
      return request('POST', 'functions/' + code + '/invoke', { body: { input } });
    },
    invokeAsync(code, input) {
      return request('POST', 'functions/' + code + '/invoke-async', { body: { input } });
    },
    getJob(runId) { return request('GET', 'functions/jobs/' + runId, {}); },
    listRuns(code, params) {
      return request('GET', 'functions/' + code + '/runs', { query: params || {} });
    },
  };

  const files = {
    list(params) { return request('GET', 'files', { query: params || {} }); },
    get(id) { return request('GET', 'files/' + id, {}); },
    getUrl(id) { return request('GET', 'files/' + id + '/url', {}); },
    upload(file, options = {}) {
      const { onProgress = null } = options;
      return request('POST', 'files/presign', {
        body: {
          filename: file.name || 'file',
          size: file.size,
          contentType: file.type || 'application/octet-stream',
        },
      }).then((presign) => {
        return new Promise((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('PUT', presign.uploadUrl || presign.url);
          xhr.upload.onprogress = (e) => {
            if (e.lengthComputable && onProgress) {
              onProgress(Math.round((e.loaded / e.total) * 100));
            }
          };
          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve({
                id: presign.fileId || presign.id,
                url: presign.downloadUrl || presign.url,
                filename: file.name,
                size: file.size,
              });
            } else {
              reject(new UniversalBackendError('UPLOAD_FAILED', 'Upload failed with status ' + xhr.status));
            }
          };
          xhr.onerror = () => {
            reject(new UniversalBackendError('UPLOAD_FAILED', 'Upload network error'));
          };
          xhr.send(file);
        });
      });
    },
    download(id) { return request('GET', 'files/' + id + '/download', {}); },
    rename(id, name) { return request('PATCH', 'files/' + id + '/rename', { body: { name } }); },
    move(id, folderId) { return request('PATCH', 'files/' + id + '/move', { body: { folderId } }); },
    delete(id) { return request('DELETE', 'files/' + id + '/item', {}); },
  };

  const apiKeys = {
    list(params) { return request('GET', 'api-keys', { query: params || {} }); },
    create(data) { return request('POST', 'api-keys', { body: data }); },
    get(id) { return request('GET', 'api-keys/' + id, {}); },
    update(id, data) { return request('PATCH', 'api-keys/' + id, { body: data }); },
    delete(id) { return request('DELETE', 'api-keys/' + id, {}); },
  };

  const plugins = {
    list() { return request('GET', 'plugins/installed', {}).then((r) => r.items || []); },
    invoke(code, action, params) {
      return request('POST', 'plugins/' + code + '/' + action, { body: params || {} });
    },
    get ai() {
      return {
        chat(messages, options = {}) {
          return request('POST', 'plugins/ai-assistant/chat', {
            body: { messages, stream: options.stream || false, ...options },
          });
        },
        image(prompt, options = {}) {
          return request('POST', 'plugins/ai-assistant/image', {
            body: { prompt, ...options },
          });
        },
      };
    },
    get music() {
      return {
        search(keyword, options = {}) {
          return request('POST', 'plugins/music-search/search', {
            body: { keyword, ...options },
          });
        },
        url(id, options = {}) {
          return request('POST', 'plugins/music-search/url', {
            body: { id, ...options },
          });
        },
      };
    },
  };

  return {
    version: VERSION,
    request,
    auth,
    tables,
    records: createRecordsClient,
    functions,
    files,
    apiKeys,
    plugins,
  };
}

export default { createClient, VERSION };

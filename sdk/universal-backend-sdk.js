/**
 * UniversalBackend JavaScript SDK
 * 万能后端官方 SDK — 零依赖，支持浏览器和 Node.js
 *
 * @version 1.0.0
 * @license MIT
 */

(function (global, factory) {
  typeof exports === 'object' && typeof module !== 'undefined'
    ? factory(exports)
    : typeof define === 'function' && define.amd
      ? define(['exports'], factory)
      : factory((global.UniversalBackend = global.UB = {}));
}(typeof self !== 'undefined' ? self : this, function (exports) {
  'use strict';

  var VERSION = '1.0.0';
  var DEFAULT_TIMEOUT = 15000;
  var DEFAULT_RETRY_MAX = 3;
  var DEFAULT_RETRY_DELAY = 500;
  var STORAGE_KEY_TOKEN = 'ub_access_token';
  var STORAGE_KEY_REFRESH_TOKEN = 'ub_refresh_token';
  var STORAGE_KEY_USER = 'ub_user';

  // ---------- 工具函数 ----------

  function getCookie(name) {
    if (typeof document === 'undefined') return '';
    var match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
    return match ? decodeURIComponent(match[2]) : '';
  }

  function getStorage(key) {
    try {
      if (typeof localStorage !== 'undefined') return localStorage.getItem(key);
      if (typeof global.__ubStore !== 'undefined') return global.__ubStore[key] || null;
    } catch (e) { /* ignore */ }
    return null;
  }

  function setStorage(key, value) {
    try {
      if (typeof localStorage !== 'undefined') { localStorage.setItem(key, value); return; }
      if (typeof global.__ubStore === 'undefined') global.__ubStore = {};
      global.__ubStore[key] = value;
    } catch (e) { /* ignore */ }
  }

  function removeStorage(key) {
    try {
      if (typeof localStorage !== 'undefined') { localStorage.removeItem(key); return; }
      if (global.__ubStore) delete global.__ubStore[key];
    } catch (e) { /* ignore */ }
  }

  function isNode() {
    return typeof process !== 'undefined' && process.versions && process.versions.node;
  }

  function buildQueryString(params) {
    if (!params) return '';
    var parts = [];
    Object.keys(params).forEach(function (key) {
      var val = params[key];
      if (val === undefined || val === null) return;
      if (Array.isArray(val)) {
        val.forEach(function (v) {
          parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(v)));
        });
      } else if (typeof val === 'object') {
        parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(JSON.stringify(val)));
      } else {
        parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(val)));
      }
    });
    return parts.length > 0 ? '?' + parts.join('&') : '';
  }

  // ---------- 错误类 ----------

  function UniversalBackendError(code, message, status, details, requestId) {
    var err = Error.call(this, message || 'Unknown error');
    this.name = 'UniversalBackendError';
    this.code = code || 'UNKNOWN_ERROR';
    this.message = err.message;
    this.status = status || 0;
    this.details = details || null;
    this.requestId = requestId || null;
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, UniversalBackendError);
    } else {
      this.stack = err.stack;
    }
  }
  UniversalBackendError.prototype = Object.create(Error.prototype);
  UniversalBackendError.prototype.constructor = UniversalBackendError;

  // ---------- 主类 ----------

  function UniversalBackend(options) {
    if (!options || !options.baseURL) {
      throw new UniversalBackendError('INVALID_ARGUMENT', 'baseURL 是必填项');
    }

    var self = this;
    this.version = VERSION;
    this._baseURL = options.baseURL.replace(/\/+$/, '');
    this._apiKey = options.apiKey || '';
    this._timeout = options.timeout || DEFAULT_TIMEOUT;
    this._retry = {
      max: options.retry && options.retry.max !== undefined ? options.retry.max : DEFAULT_RETRY_MAX,
      delay: options.retry && options.retry.delay !== undefined ? options.retry.delay : DEFAULT_RETRY_DELAY,
    };
    this._listeners = {};
    this._csrfFetched = false;
    this._csrfToken = '';
    this._cookies = {};
    this._isRefreshing = false;
    this._refreshPromise = null;

    if (options.token) {
      setStorage(STORAGE_KEY_TOKEN, options.token);
    }

    this.auth = new AuthClient(this);
    this.files = new FileClient(this);
  }

  UniversalBackend.prototype.on = function (event, handler) {
    if (!this._listeners[event]) this._listeners[event] = [];
    this._listeners[event].push(handler);
    return this;
  };

  UniversalBackend.prototype.off = function (event, handler) {
    if (!this._listeners[event]) return this;
    var idx = this._listeners[event].indexOf(handler);
    if (idx > -1) this._listeners[event].splice(idx, 1);
    return this;
  };

  UniversalBackend.prototype._emit = function (event, data) {
    var listeners = this._listeners[event];
    if (!listeners) return;
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](data); } catch (e) { /* ignore */ }
    }
  };

  UniversalBackend.prototype._getToken = function () {
    return getStorage(STORAGE_KEY_TOKEN) || '';
  };

  UniversalBackend.prototype._setToken = function (token, refreshToken) {
    if (token) setStorage(STORAGE_KEY_TOKEN, token);
    if (refreshToken !== undefined) setStorage(STORAGE_KEY_REFRESH_TOKEN, refreshToken);
  };

  UniversalBackend.prototype._clearAuth = function () {
    removeStorage(STORAGE_KEY_TOKEN);
    removeStorage(STORAGE_KEY_REFRESH_TOKEN);
    removeStorage(STORAGE_KEY_USER);
  };

  UniversalBackend.prototype._fetchCsrf = function () {
    var self = this;
    if (this._csrfFetched) return Promise.resolve();
    var fetchOpts = { method: 'GET' };
    if (!isNode()) fetchOpts.credentials = 'include';
    return fetch(this._baseURL + '/', fetchOpts)
      .then(function (resp) {
        if (isNode()) self._parseSetCookie(resp);
        self._csrfFetched = true;
      }).catch(function () {
        self._csrfFetched = true;
      });
  };

  UniversalBackend.prototype._parseSetCookie = function (resp) {
    if (!resp || !resp.headers) return;
    var setCookies = [];
    if (resp.headers.getSetCookie) {
      setCookies = resp.headers.getSetCookie();
    } else {
      var raw = resp.headers.get('set-cookie');
      if (raw) setCookies = [raw];
    }
    for (var i = 0; i < setCookies.length; i++) {
      var cookieStr = setCookies[i].split(';')[0];
      var eqIdx = cookieStr.indexOf('=');
      if (eqIdx > 0) {
        var name = cookieStr.substring(0, eqIdx).trim();
        var value = cookieStr.substring(eqIdx + 1).trim();
        try { value = decodeURIComponent(value); } catch (e) { /* ignore */ }
        this._cookies[name] = value;
        if (name === 'suda-csrf-token') {
          this._csrfToken = value;
        }
      }
    }
  };

  UniversalBackend.prototype._buildCookieHeader = function () {
    var parts = [];
    var keys = Object.keys(this._cookies);
    for (var i = 0; i < keys.length; i++) {
      parts.push(keys[i] + '=' + this._cookies[keys[i]]);
    }
    return parts.join('; ');
  };

  UniversalBackend.prototype._buildHeaders = function (extra, isForm) {
    var headers = {};
    if (!isForm) headers['Content-Type'] = 'application/json';
    headers['Accept'] = 'application/json';
    if (this._apiKey) headers['X-API-Key'] = this._apiKey;
    var token = this._getToken();
    if (token) headers['Authorization'] = 'Bearer ' + token;
    var csrf = this._csrfToken || getCookie('suda-csrf-token');
    if (csrf) headers['X-Suda-CSRF-Token'] = csrf;
    if (isNode()) {
      var cookieHeader = this._buildCookieHeader();
      if (cookieHeader) headers['Cookie'] = cookieHeader;
    }
    if (extra) Object.keys(extra).forEach(function (k) { headers[k] = extra[k]; });
    return headers;
  };

  UniversalBackend.prototype._request = function (method, path, opts) {
    var self = this;
    opts = opts || {};
    var query = opts.query || null;
    var body = opts.body !== undefined ? opts.body : null;
    var rawResponse = opts.rawResponse || false;
    var isForm = opts.isForm || false;
    var isWrite = method !== 'GET' && method !== 'HEAD';

    var url = this._baseURL + (path.charAt(0) === '/' ? path : '/api/' + path) + buildQueryString(query);

    var retryCount = 0;

    function attempt() {
      return self._fetchCsrf().then(function () {
        return new Promise(function (resolve, reject) {
          var controller = null;
          var timer = null;
          if (typeof AbortController !== 'undefined') {
            controller = new AbortController();
            timer = setTimeout(function () { controller.abort(); }, self._timeout);
          }

          var headers = self._buildHeaders(opts.headers, isForm);
          var fetchOpts = {
            method: method,
            headers: headers,
          };
          if (!isNode()) fetchOpts.credentials = 'include';
          if (controller) fetchOpts.signal = controller.signal;
          if (body !== null && !isForm && method !== 'GET' && method !== 'HEAD') {
            fetchOpts.body = typeof body === 'string' ? body : JSON.stringify(body);
          } else if (body !== null && isForm) {
            fetchOpts.body = body;
          }

          fetch(url, fetchOpts)
            .then(function (response) {
              if (timer) clearTimeout(timer);

              if (isNode()) self._parseSetCookie(response);

              // 401 自动刷新 token
              if (response.status === 401 && !opts._skipRefresh) {
                return self._handleTokenRefresh().then(function () {
                  return attempt().then(resolve).catch(reject);
                }).catch(function () {
                  var contentType = response.headers.get('content-type') || '';
                  var isJson = contentType.indexOf('application/json') !== -1;
                  return response.text().then(function (text) {
                    var data = text;
                    if (isJson && text) {
                      try { data = JSON.parse(text); } catch (e) { /* ignore */ }
                    }
                    var errMsg = '登录已过期，请重新登录';
                    var errCode = 'UNAUTHORIZED';
                    var errDetails = null;
                    var errRequestId = null;
                    if (data && typeof data === 'object') {
                      if (data.error && typeof data.error === 'object') {
                        errMsg = data.error.message || errMsg;
                        errCode = data.error.code || errCode;
                        errDetails = data.error.details || null;
                        errRequestId = data.error.requestId || null;
                      } else {
                        errMsg = data.message || data.error || errMsg;
                        errCode = data.code || errCode;
                        errDetails = data.details || data;
                        errRequestId = data.requestId || null;
                      }
                    }
                    throw new UniversalBackendError(errCode, errMsg, 401, errDetails, errRequestId);
                  }).catch(function (e) {
                    if (e instanceof UniversalBackendError) throw e;
                    throw new UniversalBackendError('UNAUTHORIZED', '登录已过期，请重新登录', 401);
                  });
                });
              }

              // 写操作 + 403 且 CSRF 没带 → 重新获取 CSRF 后重试一次
              if (response.status === 403 && isWrite && !opts._csrfRetried) {
                self._csrfFetched = false;
                opts._csrfRetried = true;
                return self._fetchCsrf().then(function () {
                  return attempt().then(resolve).catch(reject);
                });
              }

              if (rawResponse) {
                resolve(response);
                return;
              }

              var contentType = response.headers.get('content-type') || '';
              var isJson = contentType.indexOf('application/json') !== -1;

              return response.text().then(function (text) {
                var data = text;
                if (isJson && text) {
                  try { data = JSON.parse(text); } catch (e) { /* ignore */ }
                }

                if (response.ok) {
                  resolve(data);
                } else {
                  var errMsg = 'Request failed';
                  var errCode = 'REQUEST_FAILED';
                  var errDetails = null;
                  var errRequestId = null;
                  if (data && typeof data === 'object') {
                    if (data.error && typeof data.error === 'object') {
                      errMsg = data.error.message || errMsg;
                      errCode = data.error.code || errCode;
                      errDetails = data.error.details || null;
                      errRequestId = data.error.requestId || null;
                    } else {
                      errMsg = data.message || data.error || errMsg;
                      errCode = data.code || errCode;
                      errDetails = data.details || data;
                      errRequestId = data.requestId || null;
                    }
                  } else {
                    errMsg = data || errMsg;
                  }
                  throw new UniversalBackendError(errCode, errMsg, response.status, errDetails, errRequestId);
                }
              });
            })
            .catch(function (err) {
              if (timer) clearTimeout(timer);

              if (err instanceof UniversalBackendError) {
                // 5xx 自动重试
                var is5xx = err.status >= 500 && err.status < 600;
                if (is5xx && retryCount < self._retry.max) {
                  retryCount++;
                  var delay = self._retry.delay * Math.pow(2, retryCount - 1);
                  setTimeout(function () {
                    attempt().then(resolve).catch(reject);
                  }, delay);
                  return;
                }
                self._emit('error', err);
                if (err.code === 'UNAUTHORIZED') self._emit('unauthorized', err);
                reject(err);
                return;
              }

              var isAbort = err.name === 'AbortError' || (err.code && err.code === 20);
              var isNetwork = !isAbort;

              if (isNetwork && retryCount < self._retry.max) {
                retryCount++;
                var delay2 = self._retry.delay * Math.pow(2, retryCount - 1);
                setTimeout(function () {
                  attempt().then(resolve).catch(reject);
                }, delay2);
                return;
              }

              var ubErr = new UniversalBackendError(
                isAbort ? 'TIMEOUT' : 'NETWORK_ERROR',
                isAbort ? 'Request timeout' : (err.message || 'Network error'),
                0,
                null,
                null
              );
              self._emit('error', ubErr);
              reject(ubErr);
            });
        });
      });
    }

    return attempt();
  };

  UniversalBackend.prototype._handleTokenRefresh = function () {
    var self = this;
    if (this._isRefreshing && this._refreshPromise) {
      return this._refreshPromise;
    }
    var rt = getStorage(STORAGE_KEY_REFRESH_TOKEN);
    if (!rt) {
      this._clearAuth();
      this._emit('unauthorized', new UniversalBackendError('UNAUTHORIZED', 'No refresh token'));
      return Promise.reject(new UniversalBackendError('UNAUTHORIZED', 'No refresh token available'));
    }
    this._isRefreshing = true;
    this._refreshPromise = this._request('POST', 'auth/refresh', {
      body: { refreshToken: rt },
      _skipRefresh: true,
    }).then(function (res) {
      self._isRefreshing = false;
      if (res && res.token) {
        self._setToken(res.token, res.refreshToken);
        if (res.user) setStorage(STORAGE_KEY_USER, JSON.stringify(res.user));
      }
      return res;
    }).catch(function (err) {
      self._isRefreshing = false;
      self._clearAuth();
      self._emit('unauthorized', err);
      throw err;
    });
    return this._refreshPromise;
  };

  // ---------- 数据表操作 ----------

  UniversalBackend.prototype.table = function (tableCode) {
    return new TableClient(this, tableCode);
  };

  function TableClient(ub, tableCode) {
    if (!tableCode) {
      throw new UniversalBackendError('INVALID_ARGUMENT', 'tableCode 是必填项');
    }
    this._ub = ub;
    this._code = tableCode;
    this._basePath = 'tables/' + tableCode;
  }

  TableClient.prototype.list = function (params) {
    params = params || {};
    var query = {
      page: params.page || 1,
      pageSize: params.pageSize || 20,
    };
    if (params.keyword !== undefined) query.keyword = params.keyword;
    if (params.includeDeleted) query.includeDeleted = 'true';
    if (params.include !== undefined) query.include = params.include;
    return this._ub._request('GET', this._basePath + '/records', { query: query });
  };

  TableClient.prototype.get = function (id) {
    return this._ub._request('GET', this._basePath + '/records/' + id);
  };

  TableClient.prototype.create = function (data) {
    return this._ub._request('POST', this._basePath + '/records', { body: { data: data } });
  };

  TableClient.prototype.update = function (id, data) {
    return this._ub._request('PATCH', this._basePath + '/records/' + id, { body: { data: data } });
  };

  TableClient.prototype.delete = function (id, options) {
    var query = {};
    if (options && options.permanent) query.hard = 'true';
    return this._ub._request('DELETE', this._basePath + '/records/' + id, { query: query });
  };

  // Legacy helper (not part of the public agent guide).
  TableClient.prototype.restore = function (id) {
    return this._ub._request('POST', this._basePath + '/records/' + id + '/restore');
  };

  TableClient.prototype.count = function (params) {
    var self = this;
    params = params || {};
    params.pageSize = 1;
    params.page = 1;
    return this.list(params).then(function (res) {
      return { count: res.total || 0 };
    });
  };

  // Legacy helper (not part of the public agent guide).
  TableClient.prototype.query = function (params) {
    return this._ub._request('POST', this._basePath + '/query', { body: params || {} });
  };

  // Legacy helper (not part of the public agent guide).
  TableClient.prototype.bulkCreate = function (records) {
    return this._ub._request('POST', this._basePath + '/records/batch', {
      body: { action: 'create', records: records },
    });
  };

  // Legacy helper (not part of the public agent guide).
  TableClient.prototype.bulkUpdate = function (records) {
    return this._ub._request('POST', this._basePath + '/records/batch', {
      body: { action: 'update', records: records },
    });
  };

  // Legacy helper (not part of the public agent guide).
  TableClient.prototype.bulkDelete = function (ids) {
    return this._ub._request('POST', this._basePath + '/records/batch', {
      body: { action: 'delete', ids: ids },
    });
  };

  // Legacy helper (not part of the public agent guide).
  TableClient.prototype.exportCSV = function (params) {
    params = params || {};
    var query = {};
    if (params.filter) query.filter = JSON.stringify(params.filter);
    if (params.sort) query.sort = JSON.stringify(params.sort);
    if (params.fields) query.fields = params.fields.join(',');
    return this._ub._request('GET', this._basePath + '/export', {
      query: query,
      rawResponse: true,
    }).then(function (response) {
      if (typeof response.blob === 'function') return response.blob();
      if (typeof response.buffer === 'function') return response.buffer();
      return response.text();
    });
  };

  // Legacy helper (not part of the public agent guide).
  TableClient.prototype.createShare = function (options) {
    return this._ub._request('POST', this._basePath + '/share', { body: options || {} });
  };

  // Legacy helper (not part of the public agent guide).
  TableClient.prototype.revokeShare = function (token) {
    return this._ub._request('DELETE', this._basePath + '/share/' + token);
  };

  // ---------- 认证模块 ----------

  function AuthClient(ub) {
    this._ub = ub;
  }

  AuthClient.prototype.register = function (username, password) {
    return this._ub._request('POST', 'auth/register', { body: { username: username, password: password } });
  };

  AuthClient.prototype.login = function (username, password) {
    var self = this;
    return this._ub._request('POST', 'auth/login', { body: { username: username, password: password } })
      .then(function (res) {
        if (res.token) self._ub._setToken(res.token, res.refreshToken);
        if (res.user) setStorage(STORAGE_KEY_USER, JSON.stringify(res.user));
        return res;
      });
  };

  AuthClient.prototype.adminLogin = function (password) {
    var self = this;
    return this._ub._request('POST', 'admin/login', { body: { username: 'admin', password: password } })
      .then(function (res) {
        if (res.token) self._ub._setToken(res.token, res.refreshToken);
        if (res.user) setStorage(STORAGE_KEY_USER, JSON.stringify(res.user));
        return res;
      });
  };

  AuthClient.prototype.logout = function () {
    var self = this;
    return this._ub._request('POST', 'auth/logout', {})
      .catch(function () { /* ignore */ })
      .then(function () {
        self._ub._clearAuth();
        return { success: true };
      });
  };

  AuthClient.prototype.getProfile = function () {
    return this._ub._request('GET', 'auth/profile').then(function (res) {
      setStorage(STORAGE_KEY_USER, JSON.stringify(res));
      return res;
    });
  };

  AuthClient.prototype.changePassword = function (oldPassword, newPassword) {
    return this._ub._request('POST', 'auth/change-password', {
      body: { oldPassword: oldPassword, newPassword: newPassword },
    });
  };

  AuthClient.prototype.refreshToken = function () {
    return this._ub._handleTokenRefresh();
  };

  AuthClient.prototype.isLoggedIn = function () {
    return !!this._ub._getToken();
  };

  // ---------- 文件模块 ----------

  function FileClient(ub) {
    this._ub = ub;
  }

  FileClient.prototype.upload = function (file, options) {
    // 现行接口是两步：POST /api/files/presign（fileName/fileSize/fileType）
    //                -> POST /api/files/upload?fileId=...（multipart，字段名 file）
    var self = this;
    options = options || {};
    var filename = options.fileName || file.name || 'file';
    var size = typeof file.size === 'number'
      ? file.size
      : (file.byteLength !== undefined ? file.byteLength : 0);
    var contentType = options.fileType || file.type || 'application/octet-stream';

    return this._ub._request('POST', 'files/presign', {
      body: { fileName: filename, fileSize: size, fileType: contentType },
    }).then(function (presign) {
      var fileId = presign.fileId;
      var uploadUrl = presign.uploadUrl || presign.url;
      if (!fileId || !uploadUrl) {
        throw new UniversalBackendError('BAD_PRESIGN_RESPONSE', 'presign 响应缺少 fileId 或 uploadUrl');
      }
      var fullUrl = /^https?:\/\//.test(uploadUrl) ? uploadUrl : self._ub._baseURL + uploadUrl;
      var field = presign.uploadFieldName || 'file';
      var method = presign.uploadMethod || 'POST';

      var form = new FormData();
      var isBlob = typeof Blob !== 'undefined' && file instanceof Blob;
      if (isBlob) {
        form.append(field, file, filename);
      } else {
        form.append(field, new Blob([file], { type: contentType }), filename);
      }

      var headers = self._ub._buildHeaders(null, true);
      delete headers['Content-Type']; // 让 fetch 自动带 multipart boundary

      return fetch(fullUrl, { method: method, headers: headers, body: form }).then(function (resp) {
        return resp.text().then(function (text) {
          var data = text;
          try { data = JSON.parse(text); } catch (e) { /* ignore */ }
          if (!resp.ok) {
            var errObj = data && typeof data === 'object' ? data.error : null;
            var msg = (errObj && errObj.message) || (data && data.message) || ('Upload failed with status ' + resp.status);
            var code = (errObj && errObj.code) || (data && data.code) || 'UPLOAD_FAILED';
            var rid = (errObj && errObj.requestId) || (data && data.requestId) || null;
            throw new UniversalBackendError(code, msg, resp.status, null, rid);
          }
          var f = (data && data.file) || {};
          return {
            id: f.id || f.fileId || fileId,
            url: f.downloadUrl || '',
            name: f.fileName || filename,
            size: f.fileSize !== undefined ? f.fileSize : size,
            raw: data,
          };
        });
      });
    });
  };

  FileClient.prototype.uploadMultiple = function (files, options) {
    var self = this;
    var results = [];
    var chain = Promise.resolve();
    files.forEach(function (file) {
      chain = chain.then(function () {
        return self.upload(file, options).then(function (r) { results.push(r); });
      });
    });
    return chain.then(function () { return results; });
  };

  FileClient.prototype.list = function (params) {
    return this._ub._request('GET', 'files', { query: params || {} });
  };

  FileClient.prototype.get = function (id) {
    return this._ub._request('GET', 'files/' + id);
  };

  FileClient.prototype.delete = function (id) {
    return this._ub._request('DELETE', 'files/' + id + '/item');
  };

  // ---------- 云函数 ----------

  UniversalBackend.prototype.invoke = function (code, input) {
    return this._request('POST', 'functions/' + code + '/invoke', { body: { input: input } })
      .then(function (res) { return res.result !== undefined ? res.result : res; });
  };

  UniversalBackend.prototype.invokeAsync = function (code, input) {
    return this._request('POST', 'functions/' + code + '/invoke-async', { body: { input: input } });
  };

  // ---------- 导出 ----------

  exports.UniversalBackend = UniversalBackend;
  exports.UB = UniversalBackend;
  exports.UniversalBackendError = UniversalBackendError;
  exports.createClient = function (options) { return new UniversalBackend(options); };
  exports.VERSION = VERSION;
  exports.default = UniversalBackend;

  Object.defineProperty(exports, '__esModule', { value: true });
}));

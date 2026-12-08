'use strict';

// Guarded access to the EXISTING project remote helper (tmp/202-overview-remote.cjs) for the performance-goals pack.
//
// The project helper reads private/new-server/ssh.local.json into memory when it is required, and its sql() error text
// may contain psql diagnostics. Therefore:
//   * the configured new-server host/port is checked against the confirmed target BEFORE the helper is required, so a
//     changed target can never be reached by this pack;
//   * the helper object is only returned through guarded(); callers never print its raw errors (see safeCode below).
//
// Nothing here connects to anything: only the identity file is read and a module is loaded. This file is never executed
// during offline preparation.

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../../..');
// This file lives at deploy/local/performance-goals/, so the workspace root is three levels up.
const helperPath = path.join(root, 'tmp/202-overview-remote.cjs');
const sshPath = path.join(root, 'private/new-server/ssh.local.json');

const EXPECTED_HOST = '42.194.143.38';
const EXPECTED_PORT = 22;
const EXPECTED_DATABASE = 'yfn_data';
const EXPECTED_ADMIN_ROLE = 'yfn_admin';

function guarded() {
    let identity;
    try {
        identity = JSON.parse(fs.readFileSync(sshPath, 'utf8').replace(/^\uFEFF/, ''));
    } catch (error) {
        throw new Error('NEW_SERVER_IDENTITY_UNREADABLE');
    }
    if (identity.host !== EXPECTED_HOST || identity.port !== EXPECTED_PORT) {
        throw new Error('NEW_SERVER_IDENTITY_CHANGED');
    }
    identity = null;
    try {
        return require(helperPath);
    } catch (error) {
        throw new Error('REMOTE_HELPER_UNAVAILABLE');
    }
}

// Reduce an arbitrary error to an uppercase code so no raw psql/SSH text or secret can reach a receipt or console.
function safeCode(error, fallback) {
    const candidate = error && (error.safe || error.safeCode || error.message);
    return typeof candidate === 'string' && /^[A-Z0-9_]+$/.test(candidate) ? candidate : fallback;
}

function safeError(code) {
    const error = new Error(code);
    error.safe = code;
    return error;
}

// Extract ONLY the identifier of a PostgreSQL object error (never the statement text) for a sanitized receipt.
function pgIdentifier(error) {
    const text = String((error && error.message) || '');
    const patterns = [
        [/column "([a-z0-9_]{1,40})" does not exist/i, 'MISSING_COLUMN:'],
        [/relation "([a-z0-9_.]{1,80})" does not exist/i, 'MISSING_RELATION:'],
        [/permission denied for (?:table|relation|schema) ([a-z0-9_.]{1,80})/i, 'PERMISSION_DENIED:'],
        [/role "([a-z0-9_]{1,40})" does not exist/i, 'MISSING_ROLE:'],
    ];
    for (const [pattern, prefix] of patterns) {
        const match = pattern.exec(text);
        if (match) return prefix + match[1];
    }
    return null;
}

// A write probe is expected to be refused by PostgreSQL. Only the boolean outcome is reported: no raw error text is
// stored, because the psql diagnostics can contain statement fragments.
function isPermissionDenied(error) {
    const text = String((error && error.message) || '');
    return /permission denied/i.test(text) || /insufficient_privilege/i.test(text);
}

module.exports = {
    root, guarded, safeCode, safeError, pgIdentifier, isPermissionDenied,
    EXPECTED_HOST, EXPECTED_PORT, EXPECTED_DATABASE, EXPECTED_ADMIN_ROLE,
};

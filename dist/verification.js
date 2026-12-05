import { ApiError } from './errors.js';
import { segment } from './transport/index.js';
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
function parseSummary(v) {
    if (!isObj(v) || typeof v.campus_eligibility !== 'boolean' || typeof v.identity_verified !== 'boolean') {
        throw new ApiError('incompatible');
    }
    return v;
}
function parseList(v) {
    if (Array.isArray(v))
        return v;
    if (isObj(v) && Array.isArray(v.items))
        return v.items;
    throw new ApiError('incompatible');
}
export class VerificationClient {
    http;
    constructor(http) {
        this.http = http;
    }
    summary(signal) {
        return this.http.json('/api/v1/verification/me/summary', parseSummary, { signal });
    }
    schools(signal) {
        return this.http.json('/api/v1/verification/schools', (parseList), { signal });
    }
    credentials(signal) {
        return this.http.json('/api/v1/verification/me/credentials', (parseList), { signal });
    }
    applications(signal) {
        return this.http.json('/api/v1/verification/me/applications', (parseList), { signal });
    }
    cancelApplication(id, key) {
        return this.http.json(`/api/v1/verification/me/applications/${segment(id)}/cancel`, (v) => {
            if (!isObj(v))
                throw new ApiError('incompatible');
            return v;
        }, { method: 'POST', key });
    }
}
//# sourceMappingURL=verification.js.map
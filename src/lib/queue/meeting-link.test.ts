import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	ALLOWED_MEETING_HOSTS,
	getMeetingProviderLabel,
	isSafeMeetingUrl,
	normalizeMeetingLinkInput,
	validateMeetingLink
} from './meeting-link.ts';

describe('meeting-link validation', () => {
	it('menyimpan daftar host yang diizinkan sebagai konstanta', () => {
		assert.ok(ALLOWED_MEETING_HOSTS.exact.includes('meet.google.com'));
		assert.ok(ALLOWED_MEETING_HOSTS.suffixes.includes('.zoom.us'));
	});

	it('menerima tautan Google Meet dan Zoom yang valid (HTTPS)', () => {
		const meet = validateMeetingLink('https://meet.google.com/abc-defg-hij');
		assert.equal(meet.valid, true);
		if (meet.valid) {
			assert.equal(meet.provider, 'Google Meet');
			assert.equal(meet.url, 'https://meet.google.com/abc-defg-hij');
		}

		const zoomSub = validateMeetingLink('https://us02web.zoom.us/j/12345678901?pwd=AbCdEf123');
		assert.equal(zoomSub.valid, true);
		if (zoomSub.valid) {
			assert.equal(zoomSub.provider, 'Zoom');
		}

		const zoomOrg = validateMeetingLink('https://kampus-id.zoom.us/j/9988776655');
		assert.equal(zoomOrg.valid, true);

		const zoomApex = validateMeetingLink('https://zoom.us/j/12345678901');
		assert.equal(zoomApex.valid, true);
		assert.equal(getMeetingProviderLabel('https://zoom.us/j/12345678901'), 'Zoom');
	});

	it('menambahkan https:// otomatis untuk tautan salinan HP tanpa protokol (Meet & Zoom)', () => {
		assert.equal(
			normalizeMeetingLinkInput('meet.google.com/vnc-udbn-zwo'),
			'https://meet.google.com/vnc-udbn-zwo'
		);

		const meetMobile = validateMeetingLink('meet.google.com/vnc-udbn-zwo');
		assert.equal(meetMobile.valid, true);
		if (meetMobile.valid) {
			assert.equal(meetMobile.url, 'https://meet.google.com/vnc-udbn-zwo');
			assert.equal(meetMobile.provider, 'Google Meet');
		}

		const zoomMobile = validateMeetingLink('  us02web.zoom.us/j/12345678901?pwd=xyz  ');
		assert.equal(zoomMobile.valid, true);
		if (zoomMobile.valid) {
			assert.equal(zoomMobile.url, 'https://us02web.zoom.us/j/12345678901?pwd=xyz');
			assert.equal(zoomMobile.provider, 'Zoom');
		}

		const zoomApexMobile = validateMeetingLink('zoom.us/j/12345678901');
		assert.equal(zoomApexMobile.valid, true);
		if (zoomApexMobile.valid) {
			assert.equal(zoomApexMobile.url, 'https://zoom.us/j/12345678901');
		}
	});

	it('menolak non-HTTPS, protocol-relative, host lain, spoofing subdomain, userinfo, dan path kosong', () => {
		assert.equal(validateMeetingLink('http://meet.google.com/abc-defg-hij').valid, false);
		assert.equal(validateMeetingLink('http://us02web.zoom.us/j/12345678901').valid, false);
		assert.equal(validateMeetingLink('//meet.google.com/abc-defg-hij').valid, false);
		assert.equal(validateMeetingLink('evil.example/abc-defg-hij').valid, false);
		assert.equal(validateMeetingLink('meet.google.com/').valid, false);
		assert.equal(validateMeetingLink('meet.google.com/abc def').valid, false);

		// isSafeMeetingUrl untuk atribut href tetap mewajibkan awalan https:// eksplisit
		assert.equal(isSafeMeetingUrl('meet.google.com/vnc-udbn-zwo'), false);
		assert.equal(isSafeMeetingUrl('https://meet.google.com/vnc-udbn-zwo'), true);
		assert.equal(isSafeMeetingUrl('http://meet.google.com/abc-defg-hij'), false);
		assert.equal(isSafeMeetingUrl('http://us02web.zoom.us/j/12345678901'), false);
		assert.equal(isSafeMeetingUrl('https://evilzoom.us/j/12345678901'), false);
		assert.equal(isSafeMeetingUrl('https://zoom.us.evil.example/j/12345678901'), false);
		assert.equal(isSafeMeetingUrl('https://meet.google.com.evil.example/abc-defg-hij'), false);
		assert.equal(isSafeMeetingUrl('https://meet.google.com@evil.example/abc-defg-hij'), false);
		assert.equal(isSafeMeetingUrl('https://meet.google.com:8443/abc-defg-hij'), false);
		assert.equal(isSafeMeetingUrl('https://meet.google.com/'), false);
		assert.equal(isSafeMeetingUrl('https://us02web.zoom.us/'), false);
		assert.equal(isSafeMeetingUrl('javascript:alert(1)'), false);
		assert.equal(isSafeMeetingUrl(''), false);
		assert.equal(isSafeMeetingUrl(null), false);
	});
});

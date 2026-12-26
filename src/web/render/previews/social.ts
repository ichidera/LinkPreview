// Eight platform-styled link card mockups with per-platform field and image provenance.

import type { PreviewField, ScanReport, SocialPlatform, SocialPreview } from '../../../shared/types.js';
import { h } from '../../dom.js';
import { imageBox, provenancePanel } from '../common/provenance.js';
import { section } from '../common/section.js';

const STAGE_CLASS: Record<SocialPlatform, string> = {
  whatsapp: 'stage-whatsapp',
  facebook: 'stage-facebook',
  linkedin: 'stage-linkedin',
  x: 'stage-x',
  telegram: 'stage-telegram',
  discord: 'stage-discord',
  slack: 'stage-slack',
  pinterest: 'stage-pinterest',
};

function fieldByKey(card: SocialPreview, key: string): PreviewField | undefined {
  return card.fields.find((field) => field.key === key);
}

function fieldValue(card: SocialPreview, key: string): string | null {
  return fieldByKey(card, key)?.value ?? null;
}

function titleNode(card: SocialPreview, className: string): HTMLElement {
  return h('div', { class: `social-title ${className}`, text: fieldValue(card, 'title') ?? 'Untitled page' });
}

function descNode(card: SocialPreview, className: string): HTMLElement {
  const text = fieldValue(card, 'description');
  return h('div', {
    class: `social-desc ${className}${text ? '' : ' is-empty'}`,
    text: text ?? 'No description tag found.',
  });
}

function domainNode(card: SocialPreview, className: string): HTMLElement {
  return h('div', { class: `social-domain ${className}`, text: fieldValue(card, 'domain') ?? '' });
}

function media(card: SocialPreview, frame: 'wide' | 'pin' = 'wide'): HTMLElement {
  return imageBox(card.image, frame);
}

function whatsappMock(card: SocialPreview): HTMLElement {
  return h(
    'div',
    { class: 'social-mock social-mock-whatsapp' },
    media(card),
    titleNode(card, 'wa-title'),
    descNode(card, 'wa-desc'),
    domainNode(card, 'wa-domain'),
  );
}

function facebookMock(card: SocialPreview): HTMLElement {
  return h(
    'div',
    { class: 'social-mock social-mock-facebook' },
    media(card),
    h(
      'div',
      { class: 'fb-body' },
      domainNode(card, 'fb-domain'),
      titleNode(card, 'fb-title'),
      descNode(card, 'fb-desc'),
    ),
  );
}

function linkedinMock(card: SocialPreview): HTMLElement {
  return h(
    'div',
    { class: 'social-mock social-mock-linkedin' },
    media(card),
    h(
      'div',
      { class: 'li-body' },
      domainNode(card, 'li-domain'),
      titleNode(card, 'li-title'),
      descNode(card, 'li-desc'),
    ),
  );
}

function xMock(card: SocialPreview): HTMLElement {
  const cardType = (fieldValue(card, 'card') ?? '').toLowerCase();
  if (cardType === 'summary') {
    return h(
      'div',
      { class: 'social-mock social-mock-x is-summary' },
      h(
        'div',
        { class: 'x-summary-text' },
        domainNode(card, 'x-domain'),
        titleNode(card, 'x-title'),
        descNode(card, 'x-desc'),
      ),
      imageBox(card.image, 'thumb'),
    );
  }
  return h(
    'div',
    { class: 'social-mock social-mock-x' },
    media(card),
    h(
      'div',
      { class: 'x-body' },
      domainNode(card, 'x-domain'),
      titleNode(card, 'x-title'),
      descNode(card, 'x-desc'),
    ),
  );
}

function telegramMock(card: SocialPreview): HTMLElement {
  return h(
    'div',
    { class: 'social-mock social-mock-telegram' },
    media(card),
    h(
      'div',
      { class: 'tg-body' },
      h('div', { class: 'tg-site', text: fieldValue(card, 'siteName') ?? '' }),
      titleNode(card, 'tg-title'),
      descNode(card, 'tg-desc'),
    ),
  );
}

function discordMock(card: SocialPreview): HTMLElement {
  return h(
    'div',
    { class: 'social-mock social-mock-discord' },
    h('span', { class: 'dc-bar', attrs: { 'aria-hidden': 'true' } }),
    h(
      'div',
      { class: 'dc-body' },
      h('div', { class: 'dc-site', text: fieldValue(card, 'siteName') ?? '' }),
      titleNode(card, 'dc-title'),
      descNode(card, 'dc-desc'),
      media(card),
      domainNode(card, 'dc-footer'),
    ),
  );
}

function slackMock(card: SocialPreview): HTMLElement {
  return h(
    'div',
    { class: 'social-mock social-mock-slack' },
    h('span', { class: 'slack-bar', attrs: { 'aria-hidden': 'true' } }),
    h(
      'div',
      { class: 'slack-body' },
      h('div', { class: 'slack-site', text: fieldValue(card, 'siteName') ?? '' }),
      titleNode(card, 'slack-title'),
      descNode(card, 'slack-desc'),
      media(card),
      domainNode(card, 'slack-footer'),
    ),
  );
}

function pinterestMock(card: SocialPreview): HTMLElement {
  return h(
    'div',
    { class: 'social-mock social-mock-pinterest' },
    media(card, 'pin'),
    titleNode(card, 'pin-title'),
    descNode(card, 'pin-desc'),
    domainNode(card, 'pin-domain'),
  );
}

function socialMock(card: SocialPreview): HTMLElement {
  switch (card.platform) {
    case 'whatsapp':
      return whatsappMock(card);
    case 'facebook':
      return facebookMock(card);
    case 'linkedin':
      return linkedinMock(card);
    case 'x':
      return xMock(card);
    case 'telegram':
      return telegramMock(card);
    case 'discord':
      return discordMock(card);
    case 'slack':
      return slackMock(card);
    case 'pinterest':
      return pinterestMock(card);
  }
}

function socialCard(card: SocialPreview): HTMLElement {
  const head = h(
    'header',
    { class: 'mock-card-head' },
    h('h3', { class: 'mock-card-title', text: card.name }),
    h('span', { class: 'mock-card-sub', text: 'Simulated link card' }),
  );
  if (card.platform === 'x') {
    const cardType = fieldByKey(card, 'card')?.value ?? 'not set';
    head.appendChild(h('span', { class: 'badge badge-neutral', text: `card: ${cardType}` }));
  }
  return h(
    'article',
    { class: 'mock-card social-card', attrs: { 'data-platform': card.platform } },
    head,
    h('div', { class: `social-stage ${STAGE_CLASS[card.platform]}` }, socialMock(card)),
    provenancePanel({
      title: `Where the ${card.name} values came from`,
      fields: card.fields,
      images: [card.image],
    }),
  );
}

export function renderSocialSection(report: ScanReport): HTMLElement {
  const cards = report.previews.social;
  return section(
    'social',
    '05',
    'Social share cards',
    'How the link card is expected to look when shared on eight platforms. Layouts are local approximations. Most platforms read Open Graph tags; X prefers twitter:* tags and falls back to Open Graph, <title> and page text.',
    h('div', { class: 'social-grid' }, ...cards.map(socialCard)),
  );
}

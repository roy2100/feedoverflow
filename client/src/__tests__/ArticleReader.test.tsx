import { signal } from 'underreact';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

import ArticleReader, { stripMedia, htmlToPlainText } from '../components/ArticleReader';
import { decodeEntities } from '../lib/decodeEntities';
import {
  __resetProgressCache,
  clearProgress,
  hydrate as hydrateProgress,
  saveProgress,
} from '../lib/playbackProgress';
import type { Article } from '../types';
import { fireEvent, render, screen, waitFor } from './testUtils';

const noop = () => {};

const BASE_ARTICLE: Article = {
  id: 'article-123',
  feedId: 'feed-1',
  feedName: 'Test Feed',
  title: 'Test Article Title',
  summary: 'Short article summary',
  content: '',
  link: 'https://example.com/article',
  pubDate: '2025-01-01T00:00:00Z',
  author: 'Test Author',
  isStarred: false,
  audioUrl: '',
  audioDuration: '',
};

let mockFetch: ReturnType<typeof vi.fn>;

function renderReader(
  article: Article | null,
  overrides: Partial<Parameters<typeof ArticleReader>[0]> = {},
) {
  return render(
    <ArticleReader
      article={article}
      isMobile={false}
      onBack={noop}
      onToggleStar={noop}
      onPlay={noop}
      currentEpisode={null}
      isPlaying={false}
      isBuffering={false}
      {...overrides}
    />,
  );
}

beforeEach(() => {
  mockFetch = vi.fn();
  vi.stubGlobal('fetch', mockFetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('reactive article updates', () => {
  it('preserves the desktop scroller and full content while updating metadata and star handlers', async () => {
    const selected = signal<Article | null>({ ...BASE_ARTICLE, content: '<p>RSS body</p>' });
    const toggleStar = vi.fn((current: Article) => {
      selected.set({ ...current, isStarred: !current.isStarred });
    });
    const { container } = renderReader(null, { article: selected, onToggleStar: toggleStar });
    const scroller = container.querySelector<HTMLElement>('.reader-selectable')!;
    const heading = screen.getByRole('heading', { level: 1 });
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ content: '<p>Extracted body</p>' }),
    });
    fireEvent.click(screen.getByTitle('从原始网页提取全文'));
    const body = await screen.findByText('Extracted body');
    scroller.scrollTop = 240;

    fireEvent.click(screen.getByTitle('收藏'));
    expect(container.querySelector('.reader-selectable')).toBe(scroller);
    expect(scroller.scrollTop).toBe(240);
    expect(screen.getByText('Extracted body')).toBe(body);
    selected.update((current) => ({
      ...current!,
      titleZh: '新标题',
      author: 'New author',
      link: 'https://example.com/updated',
    }));
    expect(screen.getByRole('heading', { level: 1 })).toBe(heading);
    expect(heading).toHaveTextContent('新标题');
    expect(screen.getByText('New author')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '原文' })).toHaveAttribute(
      'href',
      'https://example.com/updated',
    );
    fireEvent.click(screen.getByTitle('取消收藏'));
    expect(selected.peek()?.isStarred).toBe(false);
    expect(toggleStar.mock.calls[1][0]).toMatchObject({ titleZh: '新标题', isStarred: true });
    expect(scroller.scrollTop).toBe(240);
    expect(screen.getByText('Extracted body')).toBe(body);

    selected.set({ ...BASE_ARTICLE, id: 'another', content: '<p>Another body</p>' });
    expect(screen.queryByText('Extracted body')).not.toBeInTheDocument();
    expect(screen.getByText('Another body')).toBeInTheDocument();
  });
});

// ── No article ────────────────────────────────────────────────────────────────

describe('no article', () => {
  it('shows empty state placeholder', () => {
    renderReader(null);
    expect(screen.getByText('选择一篇文章开始阅读')).toBeInTheDocument();
  });

  it('does not call fetch', () => {
    renderReader(null);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

// ── Article with content (starred, from article_states) ───────────────────────

describe('article with content (starred)', () => {
  const article: Article = {
    ...BASE_ARTICLE,
    content: '<p>Stored article content</p>',
    isStarred: true,
  };

  it('does not fetch /api/articles/:id/content', () => {
    renderReader(article);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('does not show loading spinner', () => {
    renderReader(article);
    expect(screen.queryByText('加载中…')).not.toBeInTheDocument();
  });

  it('renders the stored content', () => {
    renderReader(article);
    expect(screen.getByText('Stored article content')).toBeInTheDocument();
  });
});

// ── Article without content (from list endpoint) ──────────────────────────────

describe('article without content (list endpoint)', () => {
  it('shows loading spinner immediately', () => {
    mockFetch.mockResolvedValue({ json: () => Promise.resolve({ content: '' }) });
    renderReader(BASE_ARTICLE);
    expect(screen.getByText('加载中…')).toBeInTheDocument();
  });

  it('fetches /api/articles/:id/content with correct feedId', async () => {
    mockFetch.mockResolvedValue({ json: () => Promise.resolve({ content: '' }) });
    renderReader(BASE_ARTICLE);
    await waitFor(() =>
      expect(mockFetch).toHaveBeenCalledWith(
        `/api/articles/${BASE_ARTICLE.id}/content?feedId=${BASE_ARTICLE.feedId}`,
      ),
    );
  });

  it('hides spinner after content loads', async () => {
    mockFetch.mockResolvedValue({ json: () => Promise.resolve({ content: '<p>Fetched</p>' }) });
    renderReader(BASE_ARTICLE);
    await waitFor(() => expect(screen.queryByText('加载中…')).not.toBeInTheDocument());
  });

  it('renders content returned by the API', async () => {
    mockFetch.mockResolvedValue({
      json: () => Promise.resolve({ content: '<p>Fetched content</p>' }),
    });
    renderReader(BASE_ARTICLE);
    await waitFor(() => expect(screen.getByText('Fetched content')).toBeInTheDocument());
  });

  it('falls back to summary when API returns empty content', async () => {
    mockFetch.mockResolvedValue({ json: () => Promise.resolve({ content: '' }) });
    renderReader(BASE_ARTICLE);
    await waitFor(() => expect(screen.queryByText('加载中…')).not.toBeInTheDocument());
    expect(screen.getByText(BASE_ARTICLE.summary)).toBeInTheDocument();
  });

  it('falls back to summary when fetch rejects', async () => {
    mockFetch.mockRejectedValue(new Error('Network error'));
    renderReader(BASE_ARTICLE);
    await waitFor(() => expect(screen.queryByText('加载中…')).not.toBeInTheDocument());
    expect(screen.getByText(BASE_ARTICLE.summary)).toBeInTheDocument();
  });
});

// ── Article metadata ──────────────────────────────────────────────────────────

describe('article metadata', () => {
  it('renders article title', () => {
    mockFetch.mockResolvedValue({ json: () => Promise.resolve({ content: '' }) });
    renderReader(BASE_ARTICLE);
    expect(screen.getByRole('heading', { name: BASE_ARTICLE.title })).toBeInTheDocument();
  });

  it('renders feed name', () => {
    mockFetch.mockResolvedValue({ json: () => Promise.resolve({ content: '' }) });
    renderReader(BASE_ARTICLE);
    expect(screen.getByText(BASE_ARTICLE.feedName)).toBeInTheDocument();
  });

  it('renders author name', () => {
    mockFetch.mockResolvedValue({ json: () => Promise.resolve({ content: '' }) });
    renderReader(BASE_ARTICLE);
    expect(screen.getByText(BASE_ARTICLE.author)).toBeInTheDocument();
  });

  it('renders every author, uncapped', () => {
    mockFetch.mockResolvedValue({ json: () => Promise.resolve({ content: '' }) });
    renderReader({ ...BASE_ARTICLE, author: 'A One,B Two,C Three,D Four' });
    expect(screen.getByText('A One · B Two · C Three · D Four')).toBeInTheDocument();
  });
});

// ── Meta-row dates ────────────────────────────────────────────────────────────
// The row keeps byline, dates and actions on one line, so the dates stay compact:
// the year is dropped in the current year, and a same-day update shows time only.

describe('meta-row dates', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 6, 27, 20, 0));
    mockFetch.mockResolvedValue({ json: () => Promise.resolve({ content: '' }) });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('omits the year for a current-year article', () => {
    renderReader({ ...BASE_ARTICLE, pubDate: '2026-07-27T18:13:00' });
    expect(screen.getByText('7月27日 18:13')).toBeInTheDocument();
  });

  it('keeps the year for an older article', () => {
    renderReader({ ...BASE_ARTICLE, pubDate: '2025-07-27T18:13:00' });
    expect(screen.getByText('2025年7月27日 18:13')).toBeInTheDocument();
  });

  it('shows only the time when the update lands on the publication day', () => {
    renderReader({
      ...BASE_ARTICLE,
      pubDate: '2026-07-27T18:13:00',
      updatedAt: new Date(2026, 6, 27, 19, 2).getTime(),
    });
    expect(screen.getByText('更新于 19:02')).toBeInTheDocument();
  });

  it('shows the date when the update lands on a later day', () => {
    renderReader({
      ...BASE_ARTICLE,
      pubDate: '2026-07-27T18:13:00',
      updatedAt: new Date(2026, 6, 28, 9, 0).getTime(),
    });
    expect(screen.getByText('更新于 7月28日 09:00')).toBeInTheDocument();
  });

  it('renders no date span at all when pubDate is unparseable', () => {
    renderReader({ ...BASE_ARTICLE, pubDate: 'not-a-date' });
    // An empty span still costs the row a gap, so the byline must be the lone child.
    expect(screen.getByText('Test Author').parentElement?.childElementCount).toBe(1);
  });
});

// ── 无图模式 (text-only) ───────────────────────────────────────────────────────

describe('stripMedia', () => {
  it('removes images while preserving text content', () => {
    const html = '<p>Before</p><img src="x.jpg" alt="x"><p>After</p>';
    const out = stripMedia(html);
    expect(out).not.toContain('<img');
    expect(out).toContain('Before');
    expect(out).toContain('After');
  });

  it('removes figures, videos, iframes, and embeds', () => {
    const html =
      '<figure><img src="x.jpg"><figcaption>cap</figcaption></figure>' +
      '<video src="v.mp4"></video><iframe src="e.html"></iframe>' +
      '<embed src="o.swf"><svg><circle /></svg><p>keep</p>';
    const out = stripMedia(html);
    for (const tag of ['<figure', '<figcaption', '<video', '<iframe', '<embed', '<svg']) {
      expect(out).not.toContain(tag);
    }
    expect(out).toContain('keep');
  });

  it('drops wrappers left empty by the removed media', () => {
    const html = '<p>Before</p><div><p><img src="x.jpg"></p></div><p>After</p>';
    const out = stripMedia(html);
    expect(out).toBe('<p>Before</p><p>After</p>');
  });

  it('keeps a wrapper that still has text beside the image', () => {
    const out = stripMedia('<div><img src="x.jpg">caption text</div>');
    expect(out).toContain('caption text');
  });

  it('leaves real content (links, code, blockquotes) untouched', () => {
    const html =
      '<p><a href="/x">link</a></p><pre><code>code</code></pre><blockquote>quote</blockquote>';
    expect(stripMedia(html)).toBe(html);
  });
});

describe('decodeEntities', () => {
  it('decodes numeric character references in tag-less text', () => {
    expect(decodeEntities('just&#160;don&#8217;t&#160;have')).toBe('just don’t have');
  });

  it('decodes an ellipsis entity', () => {
    expect(decodeEntities('a [&#8230;]')).toBe('a […]');
  });
});

describe('plain-text content renders decoded entities', () => {
  it('decodes entities when content has no HTML tags', async () => {
    const article: Article = {
      ...BASE_ARTICLE,
      content: 'just&#160;don&#8217;t&#160;have&#160;it',
    };
    renderReader(article);
    await waitFor(() => expect(screen.getByText('just don’t have it')).toBeInTheDocument());
    expect(screen.queryByText(/&#160;|&#8217;/)).not.toBeInTheDocument();
  });
});

describe('article title renders decoded entities', () => {
  it('decodes entities in the title heading', async () => {
    mockFetch.mockResolvedValue({ json: () => Promise.resolve({ content: '' }) });
    const article: Article = {
      ...BASE_ARTICLE,
      title: 'Samsung&#8217;s Galaxy Z Flip 8 leaks',
    };
    renderReader(article);
    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: 'Samsung’s Galaxy Z Flip 8 leaks' }),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByText(/&#8217;/)).not.toBeInTheDocument();
  });
});

describe('WeChat-pasted inline styles', () => {
  it('strips inline style attributes so the reader typography governs', async () => {
    const article: Article = {
      ...BASE_ARTICLE,
      content:
        '<p style="text-align: justify; letter-spacing: 1.5px; font-size: 15px; ' +
        "font-family: 'PingFang SC'; color: rgba(0, 0, 0, 0.9); background-color: #ffffff;\">" +
        '与此同时 <b>Bloomberg Index</b></p>',
    };
    const { container } = renderReader(article);
    await waitFor(() => expect(screen.getByText(/与此同时/)).toBeInTheDocument());

    const p = container.querySelector('.rss-article p')!;
    // No inline styling survives — no justify stretch, no baked-in colors (dark-mode safe)
    expect(p.getAttribute('style')).toBeNull();
    // Text and tag-based emphasis are preserved
    expect(p.querySelector('b')).not.toBeNull();
    expect(p.textContent).toContain('Bloomberg Index');
  });

  it('keeps img width/height attributes for aspect-ratio while dropping inline style', async () => {
    const article: Article = {
      ...BASE_ARTICLE,
      content:
        '<p style="text-align:center"><img src="https://example.com/x.png" ' +
        'style="width: 644.938px !important; height: auto !important;" width="1080" height="393"></p>',
    };
    const { container } = renderReader(article);
    await waitFor(() => expect(container.querySelector('.rss-article img')).not.toBeNull());

    const img = container.querySelector('.rss-article img')!;
    expect(img.getAttribute('width')).toBe('1080');
    expect(img.getAttribute('height')).toBe('393');
    // The runaway inline pixel width is gone; the reader CSS (max-width:100%) can size it
    expect(img.getAttribute('style')).not.toContain('644');
  });
});

// ── 复制全文 ──────────────────────────────────────────────────────────────────

describe('htmlToPlainText', () => {
  it('separates block elements with exactly one blank line', () => {
    expect(htmlToPlainText('<p>One</p><p>Two</p>')).toBe('One\n\nTwo');
  });

  it('collapses nested wrappers instead of stacking blank lines', () => {
    expect(htmlToPlainText('<div><div><p>One</p></div></div><p>Two</p>')).toBe('One\n\nTwo');
  });

  it('keeps inline markup inline', () => {
    expect(htmlToPlainText('<p>A <b>bold</b> <a href="/x">link</a></p>')).toBe('A bold link');
  });

  it('turns <br> into a line break', () => {
    expect(htmlToPlainText('<p>One<br>Two</p>')).toBe('One\nTwo');
  });

  it('decodes entities and normalizes non-breaking spaces', () => {
    expect(htmlToPlainText('<p>just&#160;don&#8217;t</p>')).toBe('just don’t');
  });

  it('drops script and style payloads', () => {
    expect(htmlToPlainText('<style>p{color:red}</style><p>Body</p><script>x=1</script>')).toBe(
      'Body',
    );
  });

  it('returns an empty string for empty input', () => {
    expect(htmlToPlainText('')).toBe('');
  });
});

// The low-frequency actions live behind the ⋯ menu, so every one of them is two
// clicks: open the menu, then pick the item.
function openMenu() {
  fireEvent.click(screen.getByLabelText('更多操作'));
}

function clickItem(label: string) {
  fireEvent.click(screen.getByText(label));
}

describe('overflow menu', () => {
  it('keeps only 收藏 / ⋯ / 全文 / 原文 in the row', () => {
    mockFetch.mockResolvedValue({ json: () => Promise.resolve({ content: '' }) });
    renderReader(BASE_ARTICLE);
    // The three folded actions have no row-level control of their own
    expect(screen.queryByTitle('无图模式')).not.toBeInTheDocument();
    expect(screen.queryByTitle('专注阅读')).not.toBeInTheDocument();
    expect(screen.queryByText('复制全文')).not.toBeInTheDocument();
    expect(screen.getByLabelText('更多操作')).toBeInTheDocument();
  });

  it('opens and closes on the trigger', () => {
    mockFetch.mockResolvedValue({ json: () => Promise.resolve({ content: '' }) });
    renderReader(BASE_ARTICLE);
    openMenu();
    expect(screen.getByRole('menu')).toBeInTheDocument();
    openMenu();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('closes on an outside pointerdown', () => {
    mockFetch.mockResolvedValue({ json: () => Promise.resolve({ content: '' }) });
    renderReader(BASE_ARTICLE);
    openMenu();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('closes on Escape without letting it reach the app handler', () => {
    mockFetch.mockResolvedValue({ json: () => Promise.resolve({ content: '' }) });
    const appEsc = vi.fn();
    document.addEventListener('keydown', appEsc);
    renderReader(BASE_ARTICLE);
    openMenu();
    // Dispatched on body, as a real keystroke is: the menu's document-level capture
    // listener then runs before the app's document-level bubble listener.
    fireEvent.keyDown(document.body, { key: 'Escape' });
    document.removeEventListener('keydown', appEsc);

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(appEsc).not.toHaveBeenCalled();
  });

  it('omits 专注阅读 when the host provides no toggle (mobile)', () => {
    mockFetch.mockResolvedValue({ json: () => Promise.resolve({ content: '' }) });
    renderReader(BASE_ARTICLE, { isMobile: true });
    openMenu();
    expect(screen.getByText('复制全文')).toBeInTheDocument();
    expect(screen.getByText('无图模式')).toBeInTheDocument();
    expect(screen.queryByText('专注阅读')).not.toBeInTheDocument();
  });
});

describe('copy action', () => {
  let writeText: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  });

  it('copies title, plain-text body and source link', async () => {
    const article: Article = {
      ...BASE_ARTICLE,
      content: '<p>First para</p><p>Second <b>para</b></p>',
    };
    renderReader(article);
    openMenu();
    clickItem('复制全文');

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText).toHaveBeenCalledWith(
      'Test Article Title\n\nFirst para\n\nSecond para\n\n原文：https://example.com/article',
    );
  });

  it('reports the result in place, keeping the menu open', async () => {
    renderReader({ ...BASE_ARTICLE, content: '<p>Body</p>' });
    openMenu();
    clickItem('复制全文');
    await waitFor(() => expect(screen.getByText('已复制')).toBeInTheDocument());
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('copies the extracted 全文 once it replaced the RSS body', async () => {
    const article: Article = { ...BASE_ARTICLE, content: '<p>RSS body</p>' };
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ content: '<p>Extracted body</p>' }),
    });
    renderReader(article);
    fireEvent.click(screen.getByTitle('从原始网页提取全文'));
    await waitFor(() => expect(screen.getByText('Extracted body')).toBeInTheDocument());

    openMenu();
    clickItem('复制全文');
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0][0]).toContain('Extracted body');
    expect(writeText.mock.calls[0][0]).not.toContain('RSS body');
  });

  it('is disabled while the body is still loading', () => {
    mockFetch.mockReturnValue(new Promise(() => {}));
    renderReader(BASE_ARTICLE);
    openMenu();
    expect(screen.getByText('复制全文').closest('button')).toBeDisabled();
  });
});

describe('text-only toggle', () => {
  beforeEach(() => localStorage.removeItem('text-only'));
  afterEach(() => localStorage.removeItem('text-only'));

  it('strips images from the rendered body when enabled', async () => {
    const article: Article = {
      ...BASE_ARTICLE,
      content: '<p>Body text</p><img src="https://example.com/x.jpg" alt="pic">',
    };
    const { container } = renderReader(article);
    await waitFor(() => expect(screen.getByText('Body text')).toBeInTheDocument());

    // Default: image present
    expect(container.querySelector('.rss-article img')).not.toBeNull();

    // Enable 无图模式 from the ⋯ menu
    openMenu();
    clickItem('无图模式');
    await waitFor(() => expect(container.querySelector('.rss-article img')).toBeNull());
    expect(screen.getByText('Body text')).toBeInTheDocument();
  });

  it('reads the persisted preference from localStorage on mount', async () => {
    localStorage.setItem('text-only', '1');
    const article: Article = {
      ...BASE_ARTICLE,
      content: '<p>Body text</p><img src="https://example.com/x.jpg" alt="pic">',
    };
    const { container } = renderReader(article);
    await waitFor(() => expect(screen.getByText('Body text')).toBeInTheDocument());
    expect(container.querySelector('.rss-article img')).toBeNull();
    // The menu item reflects the active state with a ✓
    openMenu();
    expect(screen.getByText('无图模式').closest('button')?.textContent).toContain('无图模式');
    expect(
      screen.getByText('无图模式').closest('button')?.querySelector('.lucide-check'),
    ).not.toBeNull();
  });
});

// ── Podcast row ───────────────────────────────────────────────────────────────

describe('podcast play button', () => {
  // Carries content so the reader doesn't fetch it and leave the mock owned by
  // the hydrate case below.
  const EPISODE: Article = {
    ...BASE_ARTICLE,
    content: '<p>Episode notes</p>',
    audioUrl: 'https://example.com/ep.mp3',
  };

  afterEach(() => {
    __resetProgressCache();
  });

  it('offers 播放 for an episode with no saved position', () => {
    renderReader(EPISODE);
    expect(screen.getByText('播放')).toBeInTheDocument();
  });

  it('offers 继续 once a saved position exists, even for an episode that is not loaded', () => {
    saveProgress(EPISODE.id, 300, 1800);
    renderReader(EPISODE);
    expect(screen.getByText('继续')).toBeInTheDocument();
  });

  it('still says 播放 when the position is too small to be worth resuming', () => {
    saveProgress(EPISODE.id, 3, 1800);
    renderReader(EPISODE);
    expect(screen.getByText('播放')).toBeInTheDocument();
  });

  it('flips to 继续 when hydrate lands after the reader is already open', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ progress: { [EPISODE.id]: 420 } }),
    });
    renderReader(EPISODE);
    expect(screen.getByText('播放')).toBeInTheDocument();

    await hydrateProgress();
    await waitFor(() => expect(screen.getByText('继续')).toBeInTheDocument());
  });

  it('goes back to 播放 after the episode is played to the end', async () => {
    saveProgress(EPISODE.id, 300, 1800);
    renderReader(EPISODE);
    expect(screen.getByText('继续')).toBeInTheDocument();

    clearProgress(EPISODE.id);
    await waitFor(() => expect(screen.getByText('播放')).toBeInTheDocument());
  });
});

// ── Chapter timestamps in show notes ──────────────────────────────────────────

describe('chapter timestamps', () => {
  const NOTES =
    '<p>In this episode, we cover:</p>' +
    '<p>(00:00) What Muse is and who it’s actually built for</p>' +
    '<p>(04:41) Signing in and the onboarding flow</p>' +
    '<p>See <a href="https://example.com/t/12:34">12:34 in the link</a></p>';
  const EPISODE: Article = {
    ...BASE_ARTICLE,
    content: NOTES,
    audioUrl: 'https://example.com/ep.mp3',
  };

  it('turns each timestamp in the HTML body into a seek button', () => {
    renderReader(EPISODE);
    const buttons = screen.getAllByTitle('跳转到此处播放');
    expect(buttons.map((b) => b.textContent)).toEqual(['(00:00)', '(04:41)']);
    expect(buttons.map((b) => b.dataset.seek)).toEqual(['0', '281']);
    // The surrounding prose is untouched.
    expect(screen.getByText(/Signing in and the onboarding flow/)).toBeInTheDocument();
  });

  it('leaves a clock inside a link alone — a button cannot nest there', () => {
    renderReader(EPISODE);
    expect(screen.getByText('12:34 in the link').closest('a')).not.toBeNull();
    expect(screen.queryByText('12:34')).toBeNull();
  });

  it('turns a link that is nothing but a clock into the seek button', () => {
    // Substack's chapter list: each mark is a YouTube link with a `t=` offset, the
    // brackets sit outside the anchor as sibling text.
    const onPlay = vi.fn();
    renderReader(
      {
        ...EPISODE,
        content:
          '<p>(<a href="https://www.youtube.com/watch?v=x">00:00</a>) Intro</p>' +
          '<p>(<a href="https://www.youtube.com/watch?v=x&amp;t=155s">02:35</a>) Warp’s factory</p>' +
          '<p>[<a href="https://example.com/t"> 1:02:30 </a>] Late chapter</p>',
      },
      { onPlay },
    );
    const buttons = screen.getAllByTitle('跳转到此处播放');
    expect(buttons.map((b) => b.textContent)).toEqual(['(00:00)', '(02:35)', '[1:02:30]']);
    expect(buttons.map((b) => b.dataset.seek)).toEqual(['0', '155', '3750']);
    expect(document.querySelector('.rss-article a')).toBeNull();
    // The brackets moved into the chip; the prose keeps only its own words.
    expect(screen.getByText(/^\s*Warp’s factory$/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('(02:35)'));
    expect(onPlay).toHaveBeenCalledWith(expect.objectContaining({ id: EPISODE.id }), 155);
  });

  it('plays the episode from the clicked offset', () => {
    const onPlay = vi.fn();
    renderReader(EPISODE, { onPlay });
    fireEvent.click(screen.getByText('(04:41)'));
    expect(onPlay).toHaveBeenCalledWith(EPISODE, 281);
  });

  it('works in the plain-text body too', () => {
    const onPlay = vi.fn();
    renderReader(
      { ...EPISODE, content: '(1:52) Impact of the data center\n(11:52) Concerns' },
      {
        onPlay,
      },
    );
    expect(screen.getAllByTitle('跳转到此处播放').map((b) => b.textContent)).toEqual([
      '(1:52)',
      '(11:52)',
    ]);
    fireEvent.click(screen.getByText('(11:52)'));
    expect(onPlay).toHaveBeenCalledWith(expect.objectContaining({ id: EPISODE.id }), 712);
  });

  it('never touches an article that has no audio', () => {
    renderReader({ ...EPISODE, audioUrl: '' });
    expect(screen.queryByTitle('跳转到此处播放')).toBeNull();
    renderReader({ ...EPISODE, audioUrl: '', content: '(1:52) plain' });
    expect(screen.queryByTitle('跳转到此处播放')).toBeNull();
  });
});

// ── AI 摘要 / 翻译正文 ─────────────────────────────────────────────────────────
// Both stream from POST /api/articles/:id/ai as SSE; the reader sends the plain
// text of whatever it is showing and renders pieces as they land.
describe('article AI', () => {
  const withBody: Article = {
    ...BASE_ARTICLE,
    content: '<p>Hello world, an English paragraph.</p><p>Second one.</p>',
  };
  const sse = (frames: string) =>
    new Response(frames, { status: 200, headers: { 'content-type': 'text/event-stream' } });

  it.each(['AI 摘要', '翻译正文'])(
    'preserves %s output and the active stream across star toggles and arriving pieces',
    async (action) => {
      let controller!: ReadableStreamDefaultController<Uint8Array>;
      const stream = new ReadableStream<Uint8Array>({
        start(value) {
          controller = value;
        },
      });
      mockFetch.mockResolvedValue(
        new Response(stream, { headers: { 'content-type': 'text/event-stream' } }),
      );
      const selected = signal<Article | null>(withBody);
      renderReader(null, {
        article: selected,
        aiReady: true,
        onToggleStar: (current) => selected.set({ ...current, isStarred: !current.isStarred }),
      });
      openMenu();
      clickItem(action);
      await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
      const request = mockFetch.mock.calls[0][1] as RequestInit;
      const send = (frame: object) =>
        controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(frame)}\n\n`));
      send({ piece: '第一段' });
      const first = await screen.findByText('第一段');
      const output =
        action === 'AI 摘要' ? first.closest('section') : first.closest('[lang="zh-CN"]');
      expect(output).not.toBeNull();
      fireEvent.click(screen.getByTitle('收藏'));
      expect(request.signal?.aborted).toBe(false);
      expect(screen.getByText('第一段')).toBe(first);
      send({ piece: '第二段' });
      await screen.findByText('第二段');
      expect(screen.getByText('第一段')).toBe(first);
      expect(output?.isConnected).toBe(true);
      send({ done: true, model: 'stream-model' });
      controller.close();
      await screen.findByText(`${action === 'AI 摘要' ? 'AI 摘要' : '译文'} · stream-model`);
      expect(screen.getByText('第一段')).toBe(first);
      expect(output?.isConnected).toBe(true);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    },
  );

  it('hides both actions until an endpoint is configured', () => {
    renderReader(withBody);
    openMenu();
    expect(screen.queryByText('AI 摘要')).not.toBeInTheDocument();
    expect(screen.queryByText('翻译正文')).not.toBeInTheDocument();
  });

  it('streams a summary into a box above the body and sends the shown text', async () => {
    mockFetch.mockResolvedValue(
      sse('data: {"piece":"讲了 X。\\n- 要点一"}\n\ndata: {"done":true,"model":"m"}\n\n'),
    );
    renderReader(withBody, { aiReady: true });
    openMenu();
    clickItem('AI 摘要');

    expect(await screen.findByText('讲了 X。')).toBeInTheDocument();
    expect(screen.getByText('要点一')).toBeInTheDocument();
    expect(await screen.findByText('AI 摘要 · m')).toBeInTheDocument();
    const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/articles/article-123/ai');
    expect(JSON.parse(init.body as string)).toEqual({
      kind: 'summary',
      text: 'Hello world, an English paragraph.\n\nSecond one.',
    });
    // The body is still there underneath — a summary is about the article, not a
    // replacement for it.
    expect(screen.getByText('Hello world, an English paragraph.')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('关闭摘要'));
    expect(screen.queryByText('讲了 X。')).not.toBeInTheDocument();
  });

  it('swaps the body for the translation, back to the original, and back again without a new request', async () => {
    mockFetch.mockResolvedValue(
      sse(
        'data: {"piece":"你好世界"}\n\ndata: {"piece":"第二段"}\n\ndata: {"done":true,"model":"m"}\n\n',
      ),
    );
    renderReader(withBody, { aiReady: true });
    openMenu();
    clickItem('翻译正文');

    expect(await screen.findByText('第二段')).toBeInTheDocument();
    expect(screen.getByText('你好世界')).toBeInTheDocument();
    expect(screen.queryByText('Hello world, an English paragraph.')).not.toBeInTheDocument();
    expect(
      JSON.parse((mockFetch.mock.calls[0] as [string, RequestInit])[1].body as string).kind,
    ).toBe('translation');

    fireEvent.click(screen.getByText('查看原文'));
    expect(screen.getByText('Hello world, an English paragraph.')).toBeInTheDocument();
    expect(screen.queryByText('你好世界')).not.toBeInTheDocument();

    openMenu();
    clickItem('翻译正文');
    expect(screen.getByText('你好世界')).toBeInTheDocument();
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('keeps the paragraphs that arrived next to a mid-stream error, with 重试', async () => {
    mockFetch.mockResolvedValue(
      sse('data: {"piece":"第一段"}\n\ndata: {"error":"服务返回错误"}\n\n'),
    );
    renderReader(withBody, { aiReady: true });
    openMenu();
    clickItem('翻译正文');

    expect(await screen.findByText('服务返回错误')).toBeInTheDocument();
    expect(screen.getByText('第一段')).toBeInTheDocument();
    expect(screen.getByText('重试')).toBeInTheDocument();
  });

  it('surfaces the server hint when the endpoint is not configured server-side', async () => {
    mockFetch.mockResolvedValue(
      new Response('{"error":"请先在设置中配置翻译服务"}', {
        status: 503,
        headers: { 'content-type': 'application/json' },
      }),
    );
    renderReader(withBody, { aiReady: true });
    openMenu();
    clickItem('AI 摘要');
    expect(await screen.findByText('请先在设置中配置翻译服务')).toBeInTheDocument();
  });

  it('hides 翻译正文 for a Chinese article but keeps AI 摘要', () => {
    renderReader(
      { ...BASE_ARTICLE, content: '<p>这是一篇中文文章，讲的是苹果发布了 M5 芯片。</p>' },
      { aiReady: true },
    );
    openMenu();
    expect(screen.getByText('AI 摘要')).toBeInTheDocument();
    expect(screen.queryByText('翻译正文')).not.toBeInTheDocument();
  });

  it('drops the translation when 全文 replaces the body it was a translation of', async () => {
    mockFetch.mockResolvedValueOnce(
      sse('data: {"piece":"你好世界"}\n\ndata: {"done":true,"model":"m"}\n\n'),
    );
    renderReader(withBody, { aiReady: true });
    openMenu();
    clickItem('翻译正文');
    expect(await screen.findByText('你好世界')).toBeInTheDocument();

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ content: '<p>The whole extracted article.</p>' }),
    });
    fireEvent.click(screen.getByTitle('从原始网页提取全文'));
    expect(await screen.findByText('The whole extracted article.')).toBeInTheDocument();
    expect(screen.queryByText('你好世界')).not.toBeInTheDocument();
  });
});

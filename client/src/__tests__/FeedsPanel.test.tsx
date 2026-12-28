import { signal } from 'underreact';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import FeedsPanel from '../components/FeedsPanel';
import {
  currentSubscription,
  deviceCount,
  ensureSubscribed,
  pushBlocker,
  unsubscribeDevice,
} from '../lib/push';
import type { Feed } from '../types';
import { fireEvent, render, screen, waitFor } from './testUtils';

// jsdom has no Push API, so the real helpers all bail out early — which would
// make the toggle assertions below vacuous (onUpdate never reached).
vi.mock('../lib/push', () => ({
  ensureSubscribed: vi.fn().mockResolvedValue(undefined),
  unsubscribeDevice: vi.fn().mockResolvedValue(undefined),
  currentSubscription: vi.fn().mockResolvedValue(null),
  deviceCount: vi.fn().mockResolvedValue(1),
  pushBlocker: vi.fn().mockReturnValue(null),
}));

const feeds = [{ id: '1', name: 'HN', url: 'https://hn.example/rss' } as Feed];

function renderModal(overrides: Partial<Parameters<typeof FeedsPanel>[0]> = {}) {
  const onDelete = vi.fn().mockResolvedValue(undefined);
  const onUpdate = vi.fn().mockResolvedValue(undefined);
  render(
    <FeedsPanel
      feeds={feeds}
      onDelete={onDelete}
      onUpdate={onUpdate}
      onAdd={vi.fn()}
      {...overrides}
    />,
  );
  // Desktop rows reveal their actions on hover.
  fireEvent.mouseEnter(screen.getByText('HN').closest('div')!);
  return { onDelete, onUpdate };
}

beforeEach(() => {
  // The module mock's vi.fn()s live across tests; restoreAllMocks does not reset
  // their call history, so a later "was never called" assertion would see an
  // earlier test's call.
  vi.clearAllMocks();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.mocked(pushBlocker).mockReturnValue(null);
  vi.mocked(currentSubscription).mockResolvedValue(null);
  vi.mocked(deviceCount).mockResolvedValue(1);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('FeedsPanel delete confirmation', () => {
  it('does not delete on the first click', () => {
    const { onDelete } = renderModal();

    fireEvent.click(screen.getByTitle('删除'));

    // Deleting a feed purges its non-starred articles; one misclick between the
    // adjacent 编辑 and 删除 icons must not be able to do that.
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByTitle('再点一次确认删除')).toBeInTheDocument();
  });

  it('deletes on the second click', () => {
    const { onDelete } = renderModal();

    fireEvent.click(screen.getByTitle('删除'));
    fireEvent.click(screen.getByTitle('再点一次确认删除'));

    expect(onDelete).toHaveBeenCalledWith('1');
  });

  it('disarms after 3s so a row is never left armed', async () => {
    const { onDelete } = renderModal();
    fireEvent.click(screen.getByTitle('删除'));

    vi.advanceTimersByTime(3000);

    await waitFor(() => expect(screen.getByTitle('删除')).toBeInTheDocument());
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('disarms when the pointer leaves the row', async () => {
    const { onDelete } = renderModal();
    const row = screen.getByText('HN').closest('div')!;
    fireEvent.click(screen.getByTitle('删除'));

    fireEvent.mouseLeave(row);
    fireEvent.mouseEnter(row);

    await waitFor(() => expect(screen.getByTitle('删除')).toBeInTheDocument());
    expect(onDelete).not.toHaveBeenCalled();
  });
});

describe('FeedsPanel edit', () => {
  it.each([false, true])(
    'preserves unsaved edits across timestamp refreshes (archived=%s)',
    async (archived) => {
      const source = signal(feeds.map((feed) => ({ ...feed, archived })));
      const { onUpdate } = renderModal({ feeds: source });
      fireEvent.click(screen.getByTitle('编辑'));
      const input = screen.getByPlaceholderText('名称');
      fireEvent.input(input, { target: { value: 'Unsaved name' } });
      input.focus();

      source.update((list) => list.map((feed) => ({ ...feed, latest_article_at: Date.now() })));

      expect(screen.getByPlaceholderText('名称')).toBe(input);
      expect(input).toHaveValue('Unsaved name');
      expect(input).toHaveFocus();
      fireEvent.click(screen.getByTitle('保存'));
      await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('1', { name: 'Unsaved name' }));
    },
  );

  function openEditor(overrides: Partial<Parameters<typeof FeedsPanel>[0]> = {}) {
    const handles = renderModal(overrides);
    fireEvent.click(screen.getByTitle('编辑'));
    return handles;
  }

  it('sends the new address alone when only it changed', async () => {
    const { onUpdate } = openEditor();

    fireEvent.input(screen.getByPlaceholderText('订阅地址'), {
      target: { value: 'rsshub://hn/best' },
    });
    fireEvent.click(screen.getByTitle('保存'));

    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    // Repointing a feed keeps its articles — but only because the feed row
    // survives, so this must be a PATCH and never a delete + re-add.
    expect(onUpdate).toHaveBeenCalledWith('1', { url: 'rsshub://hn/best' });
  });

  it('sends the new name alone when only it changed', async () => {
    const { onUpdate } = openEditor();

    fireEvent.input(screen.getByPlaceholderText('名称'), { target: { value: 'Hacker News' } });
    fireEvent.click(screen.getByTitle('保存'));

    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    // An unchanged url riding along would make every rename look like a source
    // switch, and on the server it costs a dupe check it doesn't need.
    expect(onUpdate).toHaveBeenCalledWith('1', { name: 'Hacker News' });
  });

  it('stays in the editor and says why when the address is rejected', async () => {
    const onUpdate = vi.fn().mockRejectedValue(new Error('无法解析该 Feed，请检查 URL 是否正确'));
    openEditor({ onUpdate });

    fireEvent.input(screen.getByPlaceholderText('订阅地址'), {
      target: { value: 'https://typo.example/rss' },
    });
    fireEvent.click(screen.getByTitle('保存'));

    expect(await screen.findByText('无法解析该 Feed，请检查 URL 是否正确')).toBeInTheDocument();
    // The rejected address stays on screen: closing the editor would discard the
    // one copy of what needs fixing.
    expect(screen.getByPlaceholderText('订阅地址')).toHaveValue('https://typo.example/rss');
  });
});

describe('FeedsPanel push toggle', () => {
  it('registers the device, then sends push_enabled alone', async () => {
    const { onUpdate } = renderModal();

    fireEvent.click(screen.getByTitle('开启更新推送'));

    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    // Exactly push_enabled: a rename must never ride along, or the server would
    // apply both and the two fields could not be toggled independently.
    expect(onUpdate).toHaveBeenCalledWith('1', { push_enabled: true });
    expect(ensureSubscribed).toHaveBeenCalled();
  });

  it('surfaces a subscribe failure in the row instead of flipping the toggle', async () => {
    vi.mocked(ensureSubscribed).mockRejectedValueOnce(
      new Error('请先将本站添加到主屏幕，再开启推送'),
    );
    const { onUpdate } = renderModal();

    fireEvent.click(screen.getByTitle('开启更新推送'));

    await waitFor(() =>
      expect(screen.getByText('请先将本站添加到主屏幕，再开启推送')).toBeInTheDocument(),
    );
    // The feed must not be marked as pushing when this device never registered.
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('shows an enabled feed as on without hovering', () => {
    render(
      <FeedsPanel
        feeds={[{ id: '1', name: 'HN', url: 'https://hn.example/rss', push_enabled: true }]}
        onDelete={vi.fn()}
        onUpdate={vi.fn()}
        onAdd={vi.fn()}
      />,
    );

    // Which feeds notify must be answerable by scanning the list, not by
    // hovering 53 rows one at a time.
    expect(screen.getByTitle('关闭更新推送')).toBeInTheDocument();
  });
});

describe('FeedsPanel device registration', () => {
  it('says this device is not receiving even when a feed is enabled', async () => {
    // The trap this row exists for: push_enabled is global, so a device that
    // never subscribed (another browser, or the same phone after reinstalling
    // the PWA) shows every bell as on and receives nothing.
    render(
      <FeedsPanel
        feeds={[{ id: '1', name: 'HN', url: 'https://hn.example/rss', push_enabled: true }]}
        onDelete={vi.fn()}
        onUpdate={vi.fn()}
        onAdd={vi.fn()}
      />,
    );

    // Names 更新推送 outright: inside a tab listing 订阅源, a bare "不接收"
    // reads as "not receiving articles".
    expect(
      await screen.findByText('本设备不接收更新推送 · 已开启的订阅源不会推送到这里'),
    ).toBeInTheDocument();
    expect(screen.getByText('在本设备接收')).toBeInTheDocument();
    expect(screen.getByTitle('关闭更新推送')).toBeInTheDocument();
  });

  it('registers this device without touching any feed', async () => {
    const onUpdate = vi.fn();
    render(<FeedsPanel feeds={feeds} onDelete={vi.fn()} onUpdate={onUpdate} onAdd={vi.fn()} />);
    // No feed is enabled here, so the "已开启的订阅源…" clause would be noise.
    await screen.findByText('本设备不接收更新推送');
    vi.mocked(currentSubscription).mockResolvedValue({ endpoint: 'x' } as PushSubscription);

    fireEvent.click(screen.getByText('在本设备接收'));

    expect(await screen.findByText('本设备正在接收更新推送')).toBeInTheDocument();
    expect(ensureSubscribed).toHaveBeenCalled();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('deregisters this device without disabling the feed for the others', async () => {
    vi.mocked(currentSubscription).mockResolvedValue({ endpoint: 'x' } as PushSubscription);
    vi.mocked(deviceCount).mockResolvedValue(2);
    const onUpdate = vi.fn();
    render(
      <FeedsPanel
        feeds={[{ id: '1', name: 'HN', url: 'https://hn.example/rss', push_enabled: true }]}
        onDelete={vi.fn()}
        onUpdate={onUpdate}
        onAdd={vi.fn()}
      />,
    );
    expect(await screen.findByText('本设备正在接收更新推送 · 共 2 台设备')).toBeInTheDocument();
    vi.mocked(currentSubscription).mockResolvedValue(null);

    fireEvent.click(screen.getByText('不再接收'));

    expect(
      await screen.findByText('本设备不接收更新推送 · 已开启的订阅源不会推送到这里'),
    ).toBeInTheDocument();
    expect(unsubscribeDevice).toHaveBeenCalled();
    // The feed stays enabled: one device opting out must not silently cut off
    // every other device.
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('turning a feed off no longer deregisters the device', async () => {
    vi.mocked(currentSubscription).mockResolvedValue({ endpoint: 'x' } as PushSubscription);
    render(
      <FeedsPanel
        feeds={[{ id: '1', name: 'HN', url: 'https://hn.example/rss', push_enabled: true }]}
        onDelete={vi.fn()}
        onUpdate={vi.fn().mockResolvedValue(undefined)}
        onAdd={vi.fn()}
      />,
    );
    await screen.findByText(/本设备正在接收更新推送/);

    fireEvent.click(screen.getByTitle('关闭更新推送'));

    await waitFor(() => expect(screen.getByTitle('关闭更新推送')).toBeInTheDocument());
    expect(unsubscribeDevice).not.toHaveBeenCalled();
  });

  it('explains an iOS device that has not been installed to the home screen', async () => {
    vi.mocked(pushBlocker).mockReturnValue('needs-install');
    render(<FeedsPanel feeds={feeds} onDelete={vi.fn()} onUpdate={vi.fn()} onAdd={vi.fn()} />);

    expect(await screen.findByText('本设备需先添加到主屏幕，才能接收更新推送')).toBeInTheDocument();
    // No control to click: installing is a step only the user can take.
    expect(screen.queryByText('在本设备接收')).not.toBeInTheDocument();
  });
});

describe('FeedsPanel OPML export', () => {
  it('downloads the export through a blob link without navigating', async () => {
    const blob = new Blob(['<opml/>'], { type: 'text/x-opml' });
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, blob: () => Promise.resolve(blob) });
    vi.stubGlobal('fetch', fetchMock);
    const createURL = vi.fn().mockReturnValue('blob:feedoverflow/opml');
    const revokeURL = vi.fn();
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: createURL, revokeObjectURL: revokeURL }),
    );
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderModal();

    fireEvent.click(screen.getByText('导出 OPML'));

    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledWith('/api/feeds/export-opml');
    const anchor = click.mock.instances[0] as HTMLAnchorElement;
    expect(anchor.download).toBe('feedoverflow.opml');
    expect(anchor.href).toBe('blob:feedoverflow/opml');
    vi.unstubAllGlobals();
  });

  it('reports a failed export instead of opening a raw error page', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401 }));
    renderModal();

    fireEvent.click(screen.getByText('导出 OPML'));

    expect(await screen.findByText('导出失败（HTTP 401）')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('hides the export when there is nothing to export', () => {
    render(<FeedsPanel feeds={[]} onDelete={vi.fn()} onUpdate={vi.fn()} onAdd={vi.fn()} />);
    expect(screen.queryByText('导出 OPML')).not.toBeInTheDocument();
  });

  it('hides the export when every feed is archived', () => {
    render(
      <FeedsPanel
        feeds={[{ id: '1', name: 'Old', url: 'https://old.example/rss', archived: true }]}
        onDelete={vi.fn()}
        onUpdate={vi.fn()}
        onAdd={vi.fn()}
      />,
    );
    expect(screen.queryByText('导出 OPML')).not.toBeInTheDocument();
  });
});

describe('FeedsPanel archive', () => {
  it('archives an active feed in one click without confirmation', async () => {
    const onUpdate = vi.fn().mockResolvedValue(undefined);
    render(<FeedsPanel feeds={feeds} onDelete={vi.fn()} onUpdate={onUpdate} onAdd={vi.fn()} />);

    fireEvent.click(screen.getAllByTitle('归档（停止更新，保留历史）')[0]);

    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('1', { archived: true }));
  });

  it('groups archived feeds separately, hides push bell, locks URL edit, and allows restore', async () => {
    const onUpdate = vi.fn().mockResolvedValue(undefined);
    render(
      <FeedsPanel
        feeds={[
          { id: '1', name: 'Live', url: 'https://live.example/rss' },
          { id: '2', name: 'Frozen', url: 'https://frozen.example/rss', archived: true },
        ]}
        onDelete={vi.fn()}
        onUpdate={onUpdate}
        onAdd={vi.fn()}
      />,
    );

    expect(screen.getByText('已归档 (1)')).toBeInTheDocument();
    // Only the active feed renders a push bell.
    expect(screen.getAllByTitle(/更新推送/)).toHaveLength(1);

    // Edit on the archived feed locks the URL field but still allows renaming.
    fireEvent.click(screen.getAllByTitle('编辑')[1]);
    expect(screen.getByPlaceholderText('订阅地址')).toBeDisabled();
    fireEvent.input(screen.getByPlaceholderText('名称'), { target: { value: 'Frozen v2' } });
    fireEvent.click(screen.getByTitle('保存'));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('2', { name: 'Frozen v2' }));

    // Unarchive restores in one click.
    fireEvent.click(screen.getByTitle('取消归档'));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('2', { archived: false }));
  });
});

describe('FeedsPanel mobile layout', () => {
  const originalWidth = window.innerWidth;

  beforeEach(() => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 390,
    });
  });

  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: originalWidth,
    });
  });

  it('keeps only push bell and overflow toggle inline until a row is expanded', () => {
    render(
      <FeedsPanel
        feeds={[
          { id: '1', name: '少数派', url: 'https://sspai.example/rss' },
          { id: '2', name: 'Hacker News', url: 'https://hn.example/rss' },
        ]}
        onDelete={vi.fn()}
        onUpdate={vi.fn()}
        onAdd={vi.fn()}
      />,
    );

    // Push bell stays one tap away; secondary actions stay folded so feed names fit.
    expect(screen.getAllByTitle('开启更新推送')).toHaveLength(2);
    expect(screen.getAllByTitle('更多操作')).toHaveLength(2);
    expect(screen.queryByTitle('复制链接')).not.toBeInTheDocument();
    expect(screen.queryByTitle('编辑')).not.toBeInTheDocument();
    expect(screen.queryByTitle('删除')).not.toBeInTheDocument();

    // Expanding a row reveals its labeled actions; expanding another collapses the first
    // and disarms any pending delete.
    fireEvent.click(screen.getAllByTitle('更多操作')[0]);
    expect(screen.getByTitle('复制链接')).toBeInTheDocument();
    expect(screen.getByTitle('编辑')).toBeInTheDocument();
    expect(screen.getByTitle('归档（停止更新，保留历史）')).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('删除'));
    expect(screen.getByTitle('再点一次确认删除')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Hacker News'));
    expect(screen.queryByTitle('再点一次确认删除')).not.toBeInTheDocument();
    expect(screen.getByTitle('删除')).toBeInTheDocument();
  });

  it('collapses the mobile action bar when entering edit mode', () => {
    render(
      <FeedsPanel
        feeds={[{ id: '1', name: '少数派', url: 'https://sspai.example/rss' }]}
        onDelete={vi.fn()}
        onUpdate={vi.fn()}
        onAdd={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTitle('更多操作'));
    fireEvent.click(screen.getByTitle('编辑'));

    expect(screen.getByPlaceholderText('名称')).toHaveValue('少数派');
    expect(screen.queryByTitle('复制链接')).not.toBeInTheDocument();
  });
});

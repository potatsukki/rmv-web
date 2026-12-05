import { afterEach, describe, expect, it, vi } from 'vitest';
import { openExportPreview, parseExportCsv, PreviewBlockedError, showPdfPreview } from './export-preview';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('export preview', () => {
  const makeTab = () => ({
    closed: false,
    opener: {},
    close: vi.fn(),
    location: { replace: vi.fn() },
    document: { title: '', body: { textContent: '' } },
  });

  it('opens the PDF preview before the file arrives and releases the URL after the viewer closes', async () => {
    vi.useFakeTimers();
    const tab = makeTab();
    const open = vi.fn().mockReturnValue(tab);
    vi.stubGlobal('window', { open, setInterval, clearInterval });
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:pdf');
    const revokeUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const file = new Blob(['%PDF-1.7'], { type: 'application/pdf' });
    const pending = openExportPreview('Revenue Report PDF', async () => file, showPdfPreview);

    expect(open).toHaveBeenCalledWith('about:blank', '_blank');
    expect(tab.opener).toBeNull();
    expect(tab.location.replace).not.toHaveBeenCalled();
    await pending;
    expect(createUrl).toHaveBeenCalledWith(file);
    expect(tab.location.replace).toHaveBeenCalledWith('blob:pdf');
    vi.advanceTimersByTime(5000);
    expect(revokeUrl).not.toHaveBeenCalled();
    tab.closed = true;
    vi.advanceTimersByTime(5000);
    expect(revokeUrl).toHaveBeenCalledWith('blob:pdf');
  });

  it('reports blocked pop-ups before requesting the file and closes a failed preview tab', async () => {
    const open = vi.fn().mockReturnValueOnce(null).mockReturnValueOnce(makeTab());
    vi.stubGlobal('window', { open });
    const fetchFile = vi.fn().mockRejectedValue(new Error('Request failed'));
    const render = vi.fn();

    await expect(openExportPreview('CSV', fetchFile, render)).rejects.toBeInstanceOf(PreviewBlockedError);
    expect(fetchFile).not.toHaveBeenCalled();
    await expect(openExportPreview('CSV', fetchFile, render)).rejects.toThrow('Request failed');
    expect(open.mock.results[1]?.value.close).toHaveBeenCalledOnce();
    expect(render).not.toHaveBeenCalled();
  });

  it('keeps quotes, commas, multiline cells, and blank fields in the original CSV', () => {
    expect(parseExportCsv('\uFEFFCustomer,Description,Reference\r\n"Reyes, Ana","Gate ""A""\r\nSecond line",\r\nBautista,,ABC-12'))
      .toEqual([
        ['Customer', 'Description', 'Reference'],
        ['Reyes, Ana', 'Gate "A"\r\nSecond line', ''],
        ['Bautista', '', 'ABC-12'],
      ]);
    expect(parseExportCsv('')).toEqual([]);
    expect(parseExportCsv('""')).toEqual([['']]);
  });
});

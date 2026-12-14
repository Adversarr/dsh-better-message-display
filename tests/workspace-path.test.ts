import { describe, expect, it } from 'vitest'
import {
  buildSessionFileAddress,
  normalizeToolPathRelativeToCwd,
  resolveSessionFilePath,
  validateRepoRelativePath,
} from '../src/client/workspace-path.ts'

describe('validateRepoRelativePath & buildSessionFileAddress', () => {
  it('accepts clean repo-relative paths and strips leading ./ prefixes', () => {
    expect(validateRepoRelativePath('src/worker.py')).toEqual({
      ok: true,
      normalizedPath: 'src/worker.py',
    })
    expect(validateRepoRelativePath('./demos/queue.html', { requireHtmlExtension: true })).toEqual({
      ok: true,
      normalizedPath: 'demos/queue.html',
    })
    expect(validateRepoRelativePath('demos\\sub\\chart.HTML', { requireHtmlExtension: true })).toEqual({
      ok: true,
      normalizedPath: 'demos/sub/chart.HTML',
    })
  })

  it('rejects .htm when requireHtmlExtension is set (.html only)', () => {
    expect(validateRepoRelativePath('demos/queue.htm', { requireHtmlExtension: true }).ok).toBe(false)
    expect(validateRepoRelativePath('demos/queue.txt', { requireHtmlExtension: true }).ok).toBe(false)
  })

  it('rejects absolute paths, UNC, drives, URL schemes, traversal, ~, query/fragment, and control chars', () => {
    const bad = [
      '',
      '   ',
      '/etc/passwd',
      '\\windows\\system32',
      '//server/share/a.html',
      'C:/Users/a.html',
      'c:\\a.html',
      'file:///etc/passwd',
      'https://example.com/a.html',
      'javascript:alert(1)',
      '~/secret.html',
      '../outside.html',
      'demos/../../outside.html',
      'demos/./nested.html',
      'demos//double.html',
      'demos/dir/',
      'demos/a.html?x=1',
      'demos/a.html#frag',
      'demos/a\u0000.html',
      'demos/a\n.html',
    ]
    for (const p of bad) {
      expect(validateRepoRelativePath(p).ok, `expected "${p}" to be rejected`).toBe(false)
    }
  })

  it('builds encoded dsh-resource://file/session addresses matching DSH grammar', () => {
    expect(buildSessionFileAddress('sess-1', 'src/worker.py')).toBe(
      'dsh-resource://file/session/sess-1/src/worker.py',
    )
    expect(buildSessionFileAddress('sess 1', 'demos/my file.html', '/tmp/work dir')).toBe(
      'dsh-resource://file/session/sess%201//tmp/work%20dir/demos/my%20file.html',
    )
    expect(buildSessionFileAddress('s1', 'a.py', 'C:\\repo')).toBe(
      'dsh-resource://file/session/s1/C:/repo/a.py',
    )
  })

  it('normalizes tool paths relative to session cwd for provenance matching', () => {
    expect(normalizeToolPathRelativeToCwd('/ws/proj/demos/queue.html', '/ws/proj')).toBe(
      'demos/queue.html',
    )
    expect(normalizeToolPathRelativeToCwd('./demos/queue.html', '/ws/proj')).toBe('demos/queue.html')
    expect(normalizeToolPathRelativeToCwd('/other/dir/queue.html', '/ws/proj')).toBeNull()
    expect(normalizeToolPathRelativeToCwd('../outside.html', '/ws/proj')).toBeNull()
  })

  it('resolves repo-relative paths against session cwd using host separator dialect', () => {
    expect(resolveSessionFilePath('/repo', 'src/worker.py')).toBe('/repo/src/worker.py')
    expect(resolveSessionFilePath('/repo/', 'src/worker.py')).toBe('/repo/src/worker.py')
    expect(resolveSessionFilePath('C:\\repo', 'src/worker.py')).toBe('C:\\repo\\src\\worker.py')
    expect(resolveSessionFilePath('\\\\server\\share\\repo', 'src/worker.py')).toBe(
      '\\\\server\\share\\repo\\src\\worker.py',
    )
    expect(resolveSessionFilePath(undefined, 'src/worker.py')).toBe('src/worker.py')
  })
})

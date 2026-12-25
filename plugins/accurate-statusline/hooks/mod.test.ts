import { test, expect, mock } from 'claude-code/testing'

type AssistantRow = {
  id: string
  in: number
  out: number
  cr?: number
  cc?: number
}

function transcriptText(rows: AssistantRow[]): string {
  return (
    rows
      .map((r) =>
        JSON.stringify({
          type: 'assistant',
          message: {
            id: r.id,
            usage: {
              input_tokens: r.in,
              output_tokens: r.out,
              cache_read_input_tokens: r.cr ?? 0,
              cache_creation_input_tokens: r.cc ?? 0,
            },
          },
        }),
      )
      .join('\n') + '\n'
  )
}

function installBottomMocks(on: any, transcript: string, sim = { apiStepMs: 0 }) {
  // 定时器与延迟读取的直接应答（不真正起定时器）
  const clk = mock.clock(on, { now: 1000 })
  sim._clock = clk as any
  on('session.start', (_$: any, e: any) => ({ cwd: e.cwd }) as any)

  on('ui.render', (_$: any, e: any) => ({ type: 'Text', children: [e.props?.text ?? ''] }) as any)



  on('session.info', () => ({ value: { transcriptPath: '/mock/transcript.jsonl' } }) as any)
  on('session.cwd', () => ({ value: 'D:\\project\\my-app' }) as any)
  on('session.model', () => ({ value: 'group/kimi-k3.2-flash' }) as any)
  on('session.usage', () => ({
    value: {
      startedAt: 0,
      context: { tokens: 20000, window: 400000, percent: 5 },
      rateLimits: [],
    },
  }) as any)

  on('fs.stat', () => ({
    value: { size: new TextEncoder().encode(transcript).length, kind: 'file' },
  }) as any)

  on('fs.read', (_$: any, e: any) => {
    const full = new TextEncoder().encode(transcript)
    const offset = e.offset ?? 0
    const length = e.length ?? full.length
    const slice = full.slice(offset, offset + length)
    if (e.as === 'bytes') {
      let bin = ''
      for (const b of slice) bin += String.fromCharCode(b)
      return { value: { base64: btoa(bin) } } as any
    }
    return { value: new TextDecoder().decode(slice) } as any
  })

  on('turn.step', async function* (_$: any, e: any) {
    await sim._clock.advance(sim.apiStepMs)
    return { turnId: e.turnId, index: e.index, answer: 'ok', toolUses: [] } as any
  })

  on('process.run', () => ({
    value: {
      exitCode: 0,
      stdout: '# branch.oid 1234567\n# branch.head main\n M file.js\n',
      stderr: '',
      isStdoutTruncated: false,
      isStderrTruncated: false,
    },
  }) as any)
}

async function settle() {
  for (let i = 0; i < 80; i++) await Promise.resolve()
}

async function drawText($: any, existing: string | null = null): Promise<string> {
  const tree: any = await $.ui.render({
    surface: 'terminal',
    component: 'StatusLine',
    requestId: 'status-line-1',
    props: { text: existing, isManaged: false, isWorking: false, maxRows: 1, columns: 120 },
    viewport: { columns: 120, rows: 40, isFullscreen: false },
  })
  const texts: string[] = []
  const walk = (node: any) => {
    if (!node) return
    if (typeof node === 'string') {
      texts.push(node)
      return
    }
    if (Array.isArray(node)) {
      for (const n of node) walk(n)
      return
    }
    if (node.children) walk(node.children)
  }
  walk(tree)
  return texts.join('')
}

test('默认参数：显示 Context、去重累计 in/out、Cache 和 Git，不显示价格', async ($, on) => {
  installBottomMocks(
    on,
    transcriptText([
      { id: 'm1', in: 1000, out: 100, cr: 9000 },
      { id: 'm2', in: 500, out: 200, cr: 9500 },
    ]),
  )

  await $.session.start({ cwd: 'D:\\project\\my-app', surface: 'terminal', isInteractive: true })
  await settle()

  const text = await drawText($)
  expect(text.includes('kimi-k3.2-flash')).toBe(true)
  expect(text.includes('project/my-app')).toBe(true)
  expect(text.includes('main*')).toBe(true)
  expect(text.includes('Context 20k/400k (5%)')).toBe(true)
  expect(text.includes('in 20k out 300')).toBe(true)
  expect(text.includes('Cache 93%')).toBe(true)
  expect(text.includes('$')).toBe(false)
})

test('同一 message.id 多行分片只统计一次', async ($, on) => {
  installBottomMocks(
    on,
    transcriptText([
      { id: 'dup', in: 100, out: 500, cr: 1000 },
      { id: 'dup', in: 100, out: 500, cr: 1000 },
      { id: 'dup', in: 100, out: 500, cr: 1000 },
    ]),
  )

  await $.session.start({ cwd: 'D:\\project\\my-app', surface: 'terminal', isInteractive: true })
  await settle()
  const text = await drawText($)
  expect(text.includes('in 1.1k out 500')).toBe(true)
})

test('用户自定义 statusLine 命令已输出内容时不抢占', async ($, on) => {
  installBottomMocks(on, '')
  await $.session.start({ cwd: 'D:\\project\\my-app', surface: 'terminal', isInteractive: true })
  await settle()
  const text = await drawText($, 'MY_CUSTOM_BAR')
  expect(text).toBe('MY_CUSTOM_BAR')
})

test('options 关闭对应模块后不显示该段', { options: { showModel: false, showGit: false } }, async ($, on) => {
  installBottomMocks(
    on,
    transcriptText([{ id: 'a', in: 1000, out: 100, cr: 500 }]),
  )
  await $.session.start({ cwd: 'D:\\project\\my-app', surface: 'terminal', isInteractive: true })
  await settle()
  const text = await drawText($)
  expect(text.includes('kimi-k3.2-flash')).toBe(false)
  expect(text.includes('main')).toBe(false)
  expect(text.includes('Context 20k/400k (5%)')).toBe(true)
})

test("turn.step 累计真实 API 耗时（两次模型请求共 2.4s -> API 2s）", async ($, on) => {
  const sim = { apiStepMs: 1200 } as any
  installBottomMocks(on, transcriptText([{ id: "x", in: 100, out: 10, cr: 0 }]), sim)
  await $.session.start({ cwd: "D:\\project\\my-app", surface: "terminal", isInteractive: true })
  await settle()

  for (let i = 0; i < 2; i++) {
    const stream = $.turn.step({ turnId: "t" + i, index: 0, model: "test", messageCount: 1 })
    for await (const _ of stream) {}
  }
  await settle()
  const text = await drawText($)
  expect(text.includes("API 2s")).toBe(true)
})

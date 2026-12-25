import { test, expect, mock } from 'claude-code/testing'

type AssistantRow = { id: string; in: number; out: number; cr?: number; cc?: number }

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

function installBottomMocks(on: any, transcript: string, sim: any = { apiStepMs: 0 }) {
  const clk = mock.clock(on, { now: 1000 })
  sim._clock = clk as any

  on('session.start', (_$: any, e: any) => ({ cwd: e.cwd }) as any)
  on('ui.render', (_$: any, e: any) => ({ type: 'Text', children: [e.props?.text ?? ''] }) as any)

  on('session.info', () => ({ value: { transcriptPath: '/mock/transcript.jsonl' } }) as any)
  on('session.cwd', () => ({ value: 'D:\\project\\my-app' }) as any)
  on('session.model', () => ({ value: sim.modelId || 'auto/kimi-k3.2-flash[1m]' }) as any)
  on('settings.read', () => ({
    value: {
      options: [
        { label: 'Kimi K3.2 Flash', model: 'auto/kimi-k3.2-flash[1m]' },
        { label: 'GPT-6.3 Astra', model: 'auto/gpt-6.3-astra' },
      ],
    },
  }) as any)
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
    yield { kind: 'text', index: 0, text: 'hi', turnId: e.turnId }
    return { turnId: e.turnId, index: e.index, answer: 'hi', toolUses: [] } as any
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

async function drawTree($: any, existing: string | null = null): Promise<any> {
  return await $.ui.render({
    surface: 'terminal',
    component: 'StatusLine',
    requestId: 'status-line-1',
    props: { text: existing, isManaged: false, isWorking: false, maxRows: 1, columns: 120 },
    viewport: { columns: 120, rows: 40, isFullscreen: false },
  })
}

function collectTextAndColors(tree: any): { plain: string; texts: { text: string; color?: string; dim?: boolean }[] } {
  const texts: { text: string; color?: string; dim?: boolean }[] = []
  const walk = (node: any, inheritedColor?: string, inheritedDim?: boolean) => {
    if (!node) return
    if (typeof node === 'string') {
      texts.push({ text: node, color: inheritedColor, dim: inheritedDim })
      return
    }
    if (Array.isArray(node)) {
      for (const n of node) walk(n, inheritedColor, inheritedDim)
      return
    }
    const p = node.props || {}
    if (node.type === 'Text') {
      walk(node.children, p.color ?? inheritedColor, p.dimColor ?? inheritedDim)
    } else if (node.children) {
      walk(node.children, inheritedColor, inheritedDim)
    }
  }
  walk(tree)
  return { plain: texts.map((t) => t.text).join(''), texts }
}

test('带颜色组件树：Context、去重 in/out、Cache、Git 与彩色标签正确，无价格与旧 API 段', async ($, on) => {
  installBottomMocks(
    on,
    transcriptText([
      { id: 'm1', in: 1000, out: 100, cr: 9000 },
      { id: 'm2', in: 500, out: 200, cr: 9500 },
    ]),
  )

  await $.session.start({ cwd: 'D:\\project\\my-app', surface: 'terminal', isInteractive: true })
  await settle()

  const tree = await drawTree($)
  expect(tree.type).toBe('Box')
  const { plain, texts } = collectTextAndColors(tree)
  expect(plain.includes('Kimi K3.2 Flash')).toBe(true)
  expect(plain.includes('project/my-app')).toBe(true)
  expect(plain.includes('main*')).toBe(true)
  expect(plain.includes('Context 20k/400k (5%)')).toBe(true)
  expect(plain.includes('in 20k out 300')).toBe(true)
  expect(plain.includes('Cache 93%')).toBe(true)
  expect(plain.includes('$')).toBe(false)
  expect(plain.includes('API ')).toBe(false)

  expect(texts.find((t) => t.text === 'Kimi K3.2 Flash')?.color).toBe('cyan')
  expect(texts.find((t) => t.text === '20k/400k (5%)')?.color).toBe('green')
  expect(texts.find((t) => t.text === 'Context ')?.dim).toBe(true)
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
  const { plain } = collectTextAndColors(await drawTree($))
  expect(plain.includes('in 1.1k out 500')).toBe(true)
})

test('用户自定义 statusLine 命令已输出内容时不抢占', async ($, on) => {
  installBottomMocks(on, '')
  await $.session.start({ cwd: 'D:\\project\\my-app', surface: 'terminal', isInteractive: true })
  await settle()
  const tree = await drawTree($, 'MY_CUSTOM_BAR')
  const { plain } = collectTextAndColors(tree)
  expect(plain).toBe('MY_CUSTOM_BAR')
})

test('options 关闭对应模块后不显示该段', { options: { showModel: false, showGit: false } }, async ($, on) => {
  installBottomMocks(on, transcriptText([{ id: 'a', in: 1000, out: 100, cr: 500 }]))
  await $.session.start({ cwd: 'D:\\project\\my-app', surface: 'terminal', isInteractive: true })
  await settle()
  const { plain } = collectTextAndColors(await drawTree($))
  expect(plain.includes('Kimi K3.2 Flash')).toBe(false)
  expect(plain.includes('main')).toBe(false)
  expect(plain.includes('Context 20k/400k (5%)')).toBe(true)
})

test('turn.step 测量首 token 延迟并显示 TTFT (avg) 滑动平均与颜色', async ($, on) => {
  const sim = { apiStepMs: 1200 } as any
  installBottomMocks(on, transcriptText([{ id: 'x', in: 100, out: 10 }]), sim)
  await $.session.start({ cwd: 'D:\\project\\my-app', surface: 'terminal', isInteractive: true })
  await settle()

  for (let i = 0; i < 2; i++) {
    const stream = $.turn.step({ turnId: 't' + i, index: 0, model: 'test', messageCount: 1 })
    for await (const _ of stream) {}
  }
  await settle()

  const { plain, texts } = collectTextAndColors(await drawTree($))
  expect(plain.includes('TTFT 1.2s (avg)')).toBe(true)
  expect(texts.find((t) => t.text === '1.2s')?.color).toBe('green')
})

test("未在 modelPicker 中匹配到 label 时不显示原始 ID 和 [1m] 后缀", async ($, on) => {
  installBottomMocks(on, transcriptText([]), { modelId: "auto/glm-5.4[1m]" })
  await $.session.start({ cwd: "D:\\project\\my-app", surface: "terminal", isInteractive: true })
  await settle()
  const { plain } = collectTextAndColors(await drawTree($))
  expect(plain.includes("GLM 5.4")).toBe(true)
  expect(plain.includes("[1m]")).toBe(false)
  expect(plain.includes("auto/")).toBe(false)
})

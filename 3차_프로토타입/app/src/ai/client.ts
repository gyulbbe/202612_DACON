/** AI에게 묻는 한 번의 요청. 답의 모양은 언제나 schema로 묶는다. */
export interface Ask {
  task: 'review' | 'answers' | 'route' | 'redraft'
  system: string
  user: string
  schema: object
  max?: number
  /** 지시문을 뺀 알맹이. 서버에는 이것만 보낸다. */
  data?: Record<string, unknown>
}
export interface Asker {
  /** 화면에 그대로 보여 줄 모델 이름 */
  model: string
  ask(q: Ask): Promise<unknown>
}

/** 로컬 Ollama (개발·평가용) */
export function ollama(model: string, host = 'http://127.0.0.1:11434', ctx = 16384): Asker {
  return {
    model,
    async ask(q) {
      const r = await fetch(`${host}/api/chat`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model, stream: false, keep_alive: '2h', format: q.schema,
          options: { temperature: 0, seed: 7, num_ctx: ctx, num_predict: q.max ?? 200 },
          messages: [{ role: 'system', content: q.system }, { role: 'user', content: q.user }],
        }),
      })
      if (!r.ok) throw new Error(`ollama ${r.status}`)
      return JSON.parse((await r.json()).message.content)
    },
  }
}

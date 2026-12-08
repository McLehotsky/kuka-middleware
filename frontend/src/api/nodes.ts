import { request } from './http'
import type { NodeOption } from './types'

/** Map nodes for the New mission form, in configuration order. */
export function listNodes(signal?: AbortSignal): Promise<NodeOption[]> {
  return request<NodeOption[]>('/nodes', { signal })
}

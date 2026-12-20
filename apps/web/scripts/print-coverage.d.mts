/** Per part of a template version: the share of what cameras round it see that prints (`seen`), and with `quick` off the shares by area. */
export function measure(options: { key: string; quick?: boolean; by?: 'node' | 'band' | null }): Promise<Record<string, { seen: number }>>

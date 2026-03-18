export interface CycleLogEntry {
  timestamp: string;
  command: 'cycle-create' | 'cycle-outreach';
  status: 'started' | 'completed' | 'failed';
  duration_ms?: number;
  details?: {
    template_id?: number;
    template_topic?: string;
    template_status?: string;
    dms_sent?: number;
    replies_found?: number;
    conversions?: number;
    circuit_breaker_hit?: boolean;
    error?: string;
  };
}

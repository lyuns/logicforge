import type { IdeaDocument } from '../types';

export interface PresetTemplate {
  id: string;
  badge: string;
  title: string;
  rawIdea: string;
  machine: IdeaDocument['machine'];
}

export const PRESET_TEMPLATES: PresetTemplate[] = [
  {
    id: 'idea-agent-reflection',
    badge: 'AI Agent',
    title: 'AI Agent 多步反思与重试闭环',
    rawIdea: [
      '# AI Agent 多步反思与重试闭环',
      '',
      '自主编码/调研 Agent 的核心执行闭环：',
      '1. **PLANNING**：拆解用户目标并生成工具调用计划。',
      '2. **TOOL_CALLING（异步）**：执行外部 Tool / MCP 调用，必须处理工具报错与执行超时。',
      '3. **OBSERVING**：校验工具输出是否满足目标，若输出完整直接进入 `COMPLETED` 终态。',
      '4. **REFLECTING**：当执行失败或结果不达标时进入反思：在预算 `withinTokenBudget` 且未超步数 `underMaxSteps` 时重新规划，否则升级人工介入 `HUMAN_ESCALATION` 或终止 `ABORTED`。',
    ].join('\n'),
    machine: {
      id: 'ai_agent_reflection_loop',
      initial: 'PLANNING',
      description: '带预算守卫、异步异常兜底与人工升级的 Agent 反思状态机',
      states: {
        PLANNING: {
          type: 'atomic',
          description: '拆解任务目标，生成下一步工具调用计划',
          meta: { isAsync: false },
          on: {
            PLAN_READY: {
              target: 'TOOL_CALLING',
              guard: 'withinTokenBudget',
              actions: ['recordPlan', 'incrementStep'],
            },
            DIRECT_ANSWER: {
              target: 'COMPLETED',
              actions: 'emitFinalResponse',
            },
            BUDGET_EXCEEDED: {
              target: 'HUMAN_ESCALATION',
              actions: 'notifyBudgetLimit',
            },
          },
        },
        TOOL_CALLING: {
          type: 'atomic',
          description: '异步执行外部工具或 MCP 调用',
          meta: { isAsync: true, timeoutMs: 15000 },
          on: {
            TOOL_SUCCESS: {
              target: 'OBSERVING',
              actions: 'appendObservation',
            },
            TOOL_ERROR: {
              target: 'REFLECTING',
              actions: 'logToolError',
            },
            TOOL_TIMEOUT: {
              target: 'REFLECTING',
              actions: 'cancelToolCall',
            },
          },
        },
        OBSERVING: {
          type: 'atomic',
          description: '评估工具返回值并校验是否满足验收标准',
          meta: { isAsync: false },
          on: {
            GOAL_SATISFIED: {
              target: 'COMPLETED',
              actions: 'emitFinalResponse',
            },
            NEED_MORE_STEPS: [
              {
                target: 'PLANNING',
                guard: 'underMaxSteps',
                actions: 'updateScratchpad',
              },
              {
                target: 'HUMAN_ESCALATION',
                actions: 'requestHumanReview',
              },
            ],
            VERIFICATION_FAILED: {
              target: 'REFLECTING',
              actions: 'captureDiffContext',
            },
          },
        },
        REFLECTING: {
          type: 'atomic',
          description: '分析失败根因并决定修正策略或降级人工介入',
          meta: { isAsync: false },
          on: {
            REPLAN: [
              {
                target: 'PLANNING',
                guard: 'canRetryWithFix',
                actions: 'injectReflectionPrompt',
              },
              {
                target: 'HUMAN_ESCALATION',
                actions: 'attachFailureSummary',
              },
            ],
            UNRECOVERABLE_ERROR: {
              target: 'ABORTED',
              actions: 'reportFatalError',
            },
          },
        },
        HUMAN_ESCALATION: {
          type: 'atomic',
          description: '暂停自动循环，等待人类提供指导或批准继续',
          meta: { isAsync: false },
          on: {
            HUMAN_GUIDANCE: {
              target: 'PLANNING',
              actions: ['injectHumanHint', 'resetRetryCounter'],
            },
            HUMAN_ABORT: {
              target: 'ABORTED',
              actions: 'auditTermination',
            },
          },
        },
        COMPLETED: {
          type: 'final',
          description: '任务验收通过，输出最终结果',
          meta: { isAsync: false },
        },
        ABORTED: {
          type: 'final',
          description: '不可恢复异常或人工中止终态',
          meta: { isAsync: false },
        },
      },
    },
  },
  {
    id: 'idea-payment-refund',
    badge: 'FinTech',
    title: '高并发订单支付与超时退款状态机',
    rawIdea: [
      '# 高并发订单支付与超时退款状态机',
      '',
      '覆盖电商/支付核心链路中的分布式一致性和幂等兜底：',
      '- 下单后锁定库存（`INVENTORY_LOCKED`），超时未支付自动释放并取消。',
      '- 发起第三方异步扣款（`PAYING`）：网关瞬时抖动或超时在 `canRetry` 守卫内进入退避重试（`RETRY_BACKOFF`），超限则转 `PAYMENT_FAILED` 并释放库存。',
      '- 已支付订单（`PAID`）支持用户申请退款，进入异步退款通道（`REFUNDING`），具备 `REFUND_ERROR` / `REFUND_TIMEOUT` 人工对账与重试闭环。',
    ].join('\n'),
    machine: {
      id: 'payment_refund_saga',
      initial: 'CREATED',
      description: '高并发锁库存、异步扣款重试与幂等退款闭环',
      states: {
        CREATED: {
          type: 'atomic',
          description: '订单已创建，等待预占库存',
          meta: { isAsync: false },
          on: {
            LOCK_INVENTORY: {
              target: 'INVENTORY_LOCKED',
              guard: 'hasStock',
              actions: 'reserveInventory',
            },
            OUT_OF_STOCK: {
              target: 'CANCELLED',
              actions: 'notifySoldOut',
            },
          },
        },
        INVENTORY_LOCKED: {
          type: 'atomic',
          description: '库存预占成功，等待用户确认支付（15分钟超时自动释放）',
          meta: { isAsync: false },
          on: {
            START_PAY: {
              target: 'PAYING',
              guard: 'hasBalance',
              actions: 'createIdempotentPayOrder',
            },
            USER_CANCEL: {
              target: 'CANCELLED',
              actions: 'releaseInventory',
            },
          },
          after: {
            900000: {
              target: 'CANCELLED',
              actions: 'releaseExpiredInventory',
            },
          },
        },
        PAYING: {
          type: 'atomic',
          description: '异步调用第三方支付网关扣款',
          meta: { isAsync: true, timeoutMs: 5000 },
          on: {
            PAY_SUCCESS: {
              target: 'PAID',
              actions: ['recordReceipt', 'commitInventory'],
            },
            PAY_ERROR: [
              {
                target: 'RETRY_BACKOFF',
                guard: 'canRetry',
                actions: 'incrementRetryCount',
              },
              {
                target: 'PAYMENT_FAILED',
                actions: ['releaseInventory', 'notifyPayFailed'],
              },
            ],
            PAY_TIMEOUT: [
              {
                target: 'RETRY_BACKOFF',
                guard: 'canRetry',
                actions: 'queryGatewayReconcile',
              },
              {
                target: 'PAYMENT_FAILED',
                actions: ['releaseInventory', 'scheduleAsyncReconcile'],
              },
            ],
          },
        },
        RETRY_BACKOFF: {
          type: 'atomic',
          description: '指数退避等待后再次尝试幂等扣款',
          meta: { isAsync: false },
          on: {
            RETRY_NOW: {
              target: 'PAYING',
              guard: 'canRetry',
            },
            USER_CANCEL: {
              target: 'CANCELLED',
              actions: 'releaseInventory',
            },
          },
        },
        PAID: {
          type: 'atomic',
          description: '支付完成，履约中或允许在售后窗口内发起退款',
          meta: { isAsync: false },
          on: {
            REQUEST_REFUND: {
              target: 'REFUNDING',
              guard: 'isRefundEligible',
              actions: 'freezeSettlement',
            },
            SETTLE_COMPLETE: {
              target: 'SETTLED',
              actions: 'markOrderClosed',
            },
          },
        },
        REFUNDING: {
          type: 'atomic',
          description: '异步调用支付渠道原路退款',
          meta: { isAsync: true, timeoutMs: 10000 },
          on: {
            REFUND_SUCCESS: {
              target: 'REFUNDED',
              actions: ['restoreInventory', 'notifyRefundDone'],
            },
            REFUND_ERROR: {
              target: 'MANUAL_RECONCILE',
              actions: 'alertFinanceOps',
            },
            REFUND_TIMEOUT: {
              target: 'MANUAL_RECONCILE',
              actions: 'enqueueReconcileTask',
            },
          },
        },
        MANUAL_RECONCILE: {
          type: 'atomic',
          description: '退款异常挂起，等待财务/对账任务确认最终渠道状态',
          meta: { isAsync: false },
          on: {
            RECONCILE_CONFIRMED_REFUND: {
              target: 'REFUNDED',
              actions: 'closeFinanceTicket',
            },
            RECONCILE_RETRY: {
              target: 'REFUNDING',
              guard: 'canRetryRefund',
            },
          },
        },
        SETTLED: {
          type: 'final',
          description: '订单履约并结算完成终态',
          meta: { isAsync: false },
        },
        REFUNDED: {
          type: 'final',
          description: '全额原路退款成功终态',
          meta: { isAsync: false },
        },
        PAYMENT_FAILED: {
          type: 'final',
          description: '支付失败并已回滚库存终态',
          meta: { isAsync: false },
        },
        CANCELLED: {
          type: 'final',
          description: '订单取消终态',
          meta: { isAsync: false },
        },
      },
    },
  },
  {
    id: 'idea-ws-reconnect',
    badge: 'Network',
    title: 'WebSocket 指数退避断线重连',
    rawIdea: [
      '# WebSocket 指数退避断线重连',
      '',
      '长连接客户端的高可用连接状态机：',
      '- 握手建连（`CONNECTING`）与令牌鉴权（`AUTHENTICATING`）均为异步阶段，均配置了连接异常与超时兜底。',
      '- 建连成功进入 `CONNECTED` 后，定时发送心跳；支持自循环心跳保活 `HEARTBEAT_ACK`（不离开当前态）。',
      '- 发生断线或心跳超时后进入 `RECONNECT_BACKOFF`，按指数退避延迟自动重连；连续失败超过阈值（`withinMaxAttempts = false`）则触发熔断器进入 `CIRCUIT_OPEN`，避免雪崩打垮服务端。',
    ].join('\n'),
    machine: {
      id: 'ws_exponential_backoff',
      initial: 'DISCONNECTED',
      description: '带心跳自循环、指数退避重连与熔断保护的 WebSocket 客户端状态机',
      states: {
        DISCONNECTED: {
          type: 'atomic',
          description: '初始断开状态，等待发起连接',
          meta: { isAsync: false },
          on: {
            CONNECT: {
              target: 'CONNECTING',
              actions: 'resetBackoff',
            },
            SHUTDOWN: {
              target: 'CLOSED',
            },
          },
        },
        CONNECTING: {
          type: 'atomic',
          description: '异步 TCP/TLS + WebSocket Upgrade 握手',
          meta: { isAsync: true, timeoutMs: 4000 },
          on: {
            SOCKET_OPEN: {
              target: 'AUTHENTICATING',
              actions: 'sendAuthFrame',
            },
            SOCKET_ERROR: {
              target: 'RECONNECT_BACKOFF',
              actions: 'recordConnectFailure',
            },
            CONNECT_TIMEOUT: {
              target: 'RECONNECT_BACKOFF',
              actions: 'abortPendingSocket',
            },
          },
        },
        AUTHENTICATING: {
          type: 'atomic',
          description: '异步校验会话 Token 并恢复订阅主题',
          meta: { isAsync: true, timeoutMs: 3000 },
          on: {
            AUTH_OK: {
              target: 'CONNECTED',
              actions: ['resetBackoff', 'resubscribeChannels'],
            },
            AUTH_REJECTED: {
              target: 'CLOSED',
              actions: 'clearInvalidToken',
            },
            AUTH_TIMEOUT: {
              target: 'RECONNECT_BACKOFF',
              actions: 'closeSocket',
            },
          },
        },
        CONNECTED: {
          type: 'atomic',
          description: '在线收发消息，周期性 Ping/Pong 心跳保活',
          meta: { isAsync: false },
          on: {
            HEARTBEAT_ACK: {
              target: 'CONNECTED',
              actions: 'refreshLastPong',
            },
            HEARTBEAT_TIMEOUT: {
              target: 'RECONNECT_BACKOFF',
              actions: 'forceCloseZombieSocket',
            },
            SOCKET_CLOSED: {
              target: 'RECONNECT_BACKOFF',
              actions: 'scheduleReconnect',
            },
            SHUTDOWN: {
              target: 'CLOSED',
              actions: 'sendCloseFrame',
            },
          },
        },
        RECONNECT_BACKOFF: {
          type: 'atomic',
          description: '指数退避等待（含随机抖动 Jitter），防止重连风暴',
          meta: { isAsync: false },
          on: {
            MANUAL_RETRY: {
              target: 'CONNECTING',
              guard: 'withinMaxAttempts',
              actions: 'increaseBackoffDelay',
            },
            SHUTDOWN: {
              target: 'CLOSED',
            },
          },
          after: {
            2000: [
              {
                target: 'CONNECTING',
                guard: 'withinMaxAttempts',
                actions: 'increaseBackoffDelay',
              },
              {
                target: 'CIRCUIT_OPEN',
                actions: 'tripCircuitBreaker',
              },
            ],
          },
        },
        CIRCUIT_OPEN: {
          type: 'atomic',
          description: '熔断打开：暂停自动重连，等待网络恢复或手动重连',
          meta: { isAsync: false },
          on: {
            NETWORK_ONLINE: {
              target: 'CONNECTING',
              actions: 'resetBackoff',
            },
            SHUTDOWN: {
              target: 'CLOSED',
            },
          },
        },
        CLOSED: {
          type: 'final',
          description: '客户端主动关闭或鉴权失效终态',
          meta: { isAsync: false },
        },
      },
    },
  },
  {
    id: 'idea-ci-release-pipeline',
    badge: 'Parallel',
    title: 'CI/CD 并行构建与校验发布流水线（Parallel Statechart）',
    rawIdea: [
      '# CI/CD 并行构建与校验发布流水线（Parallel Statechart）',
      '',
      '演示 Harel Statechart / XState v5 **并行状态（`type: "parallel"`）** 与 **`onDone` 汇合**：',
      '1. 进入 `Releasing` 并行容器后，两条独立流水线同时运行：',
      '   - **Checks 区域**：执行静态检查与单测（`Linting`），支持自动修复重试（`AUTO_FIX -> Retrying`），通过后进入终态（`PASS -> Checked`）。',
      '   - **Build 区域**（带共享并发配额 `meta.capacity: "max 4 workers"`）：排队等待构建机（`Queued`）→ 编译构建（`Compiling`）→ 打包制品（`Packaging`）→ 完成（`Done`）或失败兜底（`Failed`）。',
      '2. 只有当 `Checks` 与 `Build` 两个并行区域都到达 `final` 终态时，`Releasing` 的 `onDone` 自动触发并汇合流转至 `Published`。',
    ].join('\n'),
    machine: {
      id: 'ci_release_pipeline',
      initial: 'Releasing',
      description: '静态校验与多平台编译打包并发执行，双通道均完成后通过 onDone 自动汇合发布',
      states: {
        Releasing: {
          type: 'parallel',
          description: '校验与构建双区域并发执行，全部区域达到 final 后触发 onDone 进入 Published',
          meta: { isAsync: false, capacity: 'max 4 workers' },
          states: {
            Checks: {
              type: 'compound',
              initial: 'Linting',
              description: '代码质量校验轨道：Lint、类型检查与自动化单测',
              meta: { isAsync: false },
              states: {
                Linting: {
                  type: 'atomic',
                  description: '运行静态代码扫描与单元测试，可自动修复或直接通过',
                  meta: { isAsync: false },
                  on: {
                    AUTO_FIX: 'Retrying',
                    PASS: 'Checked',
                  },
                },
                Retrying: {
                  type: 'atomic',
                  description: '应用自动格式化修复后重新执行校验',
                  meta: { isAsync: false },
                  on: {
                    PASS: 'Checked',
                  },
                },
                Checked: {
                  type: 'final',
                  description: '所有代码质量检查已通过',
                  meta: { isAsync: false },
                },
              },
            },
            Build: {
              type: 'compound',
              initial: 'Queued',
              description: '编译打包轨道：受限于构建机并发池，排队、编译并产出发布包',
              meta: { isAsync: false, capacity: 'max 4 workers' },
              states: {
                Queued: {
                  type: 'atomic',
                  description: '等待空闲 CI Runner 构建节点（并发池上限 4）',
                  meta: { isAsync: false },
                  on: {
                    RUNNER_READY: 'Compiling',
                  },
                },
                Compiling: {
                  type: 'atomic',
                  description: '正在编译目标平台二进制产物',
                  meta: { isAsync: false },
                  on: {
                    BUILD_OK: 'Packaging',
                    ERROR: 'Failed',
                  },
                },
                Packaging: {
                  type: 'atomic',
                  description: '签名并打包构建制品上传至发布仓库',
                  meta: { isAsync: false },
                  on: {
                    ARTIFACT_READY: 'Done',
                  },
                },
                Done: {
                  type: 'final',
                  description: '构建制品已就绪',
                  meta: { isAsync: false },
                },
                Failed: {
                  type: 'final',
                  description: '构建失败并已归档错误日志',
                  meta: { isAsync: false },
                },
              },
            },
          },
          onDone: 'Published',
        },
        Published: {
          type: 'final',
          description: '校验与构建双通道均已完成，版本发布闭环结束',
          meta: { isAsync: false },
        },
      },
    },
  },
];

export function buildSeedDocuments(): IdeaDocument[] {
  const baseTime = Date.now();
  return PRESET_TEMPLATES.map((tpl, idx) => ({
    id: tpl.id,
    title: tpl.title,
    rawIdea: tpl.rawIdea,
    updatedAt: new Date(baseTime - idx * 60_000).toISOString(),
    lastModifiedBy: 'user',
    machine: structuredClone(tpl.machine),
  }));
}

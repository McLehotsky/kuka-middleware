import { describe, expect, it } from 'vitest'
import {
  actionsFor,
  fieldLabel,
  newStep,
  nodeLabel,
  OFFERED_MISSION_TYPES,
  stepsForType,
  fromServerErrors,
  moveStep,
  newDraft,
  toCreateRequest,
  validateDraft,
  type MissionDraft,
} from './missionForm'

function validDraft(): MissionDraft {
  const draft = newDraft()
  draft.missionType = 'RACK_MOVE'
  draft.steps[0]!.nodeCode = 'A-01-PICK'
  draft.steps[0]!.action = 'Load'
  draft.steps[1]!.nodeCode = 'B-02-DROP'
  draft.steps[1]!.action = 'Unload'
  return draft
}

describe('newDraft', () => {
  it('defaults the priority to 2 (normal)', () => {
    expect(newDraft().priority).toBe(2)
  })

  it('defaults the robot to automatic (none)', () => {
    expect(newDraft().robotId).toBeNull()
  })

  it('defaults the mission type to MOVE', () => {
    expect(newDraft().missionType).toBe('MOVE')
  })

  it('starts with two steps without a node that wait (MOVE; KUKA FM needs at least 2)', () => {
    expect(newDraft().steps.map((s) => [s.nodeCode, s.action])).toEqual([
      ['', 'Wait'],
      ['', 'Wait'],
    ])
  })
})

describe('OFFERED_MISSION_TYPES', () => {
  it('offers MOVE first, then RACK_MOVE, and hides ROLLER_MOVE (Q19)', () => {
    expect(OFFERED_MISSION_TYPES).toEqual(['MOVE', 'RACK_MOVE'])
  })
})

describe('actionsFor', () => {
  it('allows only Wait in a MOVE', () => {
    expect(actionsFor('MOVE')).toEqual(['Wait'])
  })

  it('allows Load, Unload and Wait in a RACK_MOVE', () => {
    expect(actionsFor('RACK_MOVE')).toEqual(['Load', 'Unload', 'Wait'])
  })
})

describe('newStep', () => {
  it('waits by default in a MOVE', () => {
    expect(newStep('MOVE').action).toBe('Wait')
  })

  it('has no action yet in a RACK_MOVE', () => {
    expect(newStep('RACK_MOVE').action).toBe('')
  })
})

describe('stepsForType', () => {
  const steps = [
    { key: 1, nodeCode: 'N1', action: 'Load' as const },
    { key: 2, nodeCode: 'N2', action: '' as const },
  ]

  it('sets every action to Wait when the type becomes MOVE, keeping nodes and keys', () => {
    expect(stepsForType(steps, 'MOVE')).toEqual([
      { key: 1, nodeCode: 'N1', action: 'Wait' },
      { key: 2, nodeCode: 'N2', action: 'Wait' },
    ])
  })

  it('leaves the steps unchanged for RACK_MOVE', () => {
    expect(stepsForType(steps, 'RACK_MOVE')).toBe(steps)
  })
})

describe('nodeLabel', () => {
  const nodes = [{ code: 'Labak-CHTN-27', label: '27' }]

  it('returns the label of a known node', () => {
    expect(nodeLabel('Labak-CHTN-27', nodes)).toBe('27')
  })

  it('falls back to the raw code for an unknown node', () => {
    expect(nodeLabel('Labak-CHTN-99', nodes)).toBe('Labak-CHTN-99')
  })
})

describe('validateDraft', () => {
  it('accepts a minimal valid mission with two steps', () => {
    expect(validateDraft(validDraft())).toEqual({})
  })

  it('keys step errors like the API, indexed from 0', () => {
    const draft = validDraft()
    draft.steps.push({ key: 99, nodeCode: '   ', action: '' })
    expect(validateDraft(draft)).toEqual({
      'steps[2].nodeCode': 'Choose a node.',
      'steps[2].action': 'Choose an action.',
    })
  })

  it('accepts a node code of exactly 64 characters', () => {
    const draft = validDraft()
    draft.steps[0]!.nodeCode = 'N'.repeat(64)
    expect(validateDraft(draft)).toEqual({})
  })

  it('rejects a node code of 65 characters', () => {
    const draft = validDraft()
    draft.steps[0]!.nodeCode = 'N'.repeat(65)
    expect(Object.keys(validateDraft(draft))).toEqual(['steps[0].nodeCode'])
  })

  it('accepts an external reference of exactly 100 characters', () => {
    const draft = validDraft()
    draft.externalRef = 'E'.repeat(100)
    expect(validateDraft(draft)).toEqual({})
  })

  it('rejects an external reference of 101 characters', () => {
    const draft = validDraft()
    draft.externalRef = 'E'.repeat(101)
    expect(Object.keys(validateDraft(draft))).toEqual(['externalRef'])
  })

  it.each([0, 4])('rejects priority %i', (priority) => {
    const draft = validDraft()
    draft.priority = priority
    expect(Object.keys(validateDraft(draft))).toEqual(['priority'])
  })

  it('rejects a missing mission type', () => {
    const draft = validDraft()
    draft.missionType = ''
    expect(Object.keys(validateDraft(draft))).toEqual(['missionType'])
  })

  it('rejects ROLLER_MOVE, which the form does not offer (Q19)', () => {
    const draft = validDraft()
    draft.missionType = 'ROLLER_MOVE'
    expect(Object.keys(validateDraft(draft))).toEqual(['missionType'])
  })

  it('accepts a MOVE where every step waits', () => {
    const draft = validDraft()
    draft.missionType = 'MOVE'
    draft.steps.forEach((s) => (s.action = 'Wait'))
    expect(validateDraft(draft)).toEqual({})
  })

  it.each(['Load', 'Unload'] as const)('rejects %s in a MOVE on that step', (action) => {
    const draft = validDraft()
    draft.missionType = 'MOVE'
    draft.steps.forEach((s) => (s.action = 'Wait'))
    draft.steps[1]!.action = action
    expect(validateDraft(draft)).toEqual({
      'steps[1].action': 'A MOVE mission only waits at each node. Choose Wait.',
    })
  })

  it('rejects a step without a node', () => {
    const draft = validDraft()
    draft.steps[0]!.nodeCode = ''
    expect(validateDraft(draft)).toEqual({ 'steps[0].nodeCode': 'Choose a node.' })
  })

  it('rejects an empty step list', () => {
    const draft = validDraft()
    draft.steps = []
    expect(Object.keys(validateDraft(draft))).toEqual(['steps'])
  })

  it('rejects a single step', () => {
    const draft = validDraft()
    draft.steps = draft.steps.slice(0, 1)
    expect(validateDraft(draft)).toEqual({ steps: 'Add at least two steps.' })
  })

  it('treats the action as an exact, case-sensitive value', () => {
    const draft = validDraft()
    // @ts-expect-error – simulates a wrong-case value reaching the form
    draft.steps[0]!.action = 'load'
    expect(Object.keys(validateDraft(draft))).toEqual(['steps[0].action'])
  })
})

describe('toCreateRequest', () => {
  it('trims values, sends no robot and null for an empty external ref', () => {
    const draft = validDraft()
    draft.steps[0]!.nodeCode = '  A-01-PICK '
    draft.externalRef = '   '
    expect(toCreateRequest(draft)).toEqual({
      missionType: 'RACK_MOVE',
      priority: 2,
      robotId: null,
      externalRef: null,
      steps: [
        { nodeCode: 'A-01-PICK', action: 'Load' },
        { nodeCode: 'B-02-DROP', action: 'Unload' },
      ],
    })
  })
})

describe('toCreateRequest robot (Q-R)', () => {
  it('sends the chosen robot id', () => {
    const draft = validDraft()
    draft.robotId = 7
    expect(toCreateRequest(draft).robotId).toBe(7)
  })
})

describe('fromServerErrors', () => {
  it('keeps the first message per key and drops empty lists', () => {
    expect(fromServerErrors({ 'steps[2].nodeCode': ['first', 'second'], robotId: [] })).toEqual({
      'steps[2].nodeCode': 'first',
    })
  })
})

describe('fieldLabel', () => {
  it.each([
    ['steps[2].nodeCode', 'Step 3 – node'],
    ['steps[0].action', 'Step 1 – action'],
    ['robotId', 'Robot'],
  ])('names %s as "%s"', (key, label) => {
    expect(fieldLabel(key)).toBe(label)
  })
})

describe('moveStep', () => {
  const steps = [1, 2, 3].map((key) => ({ key, nodeCode: `N${key}`, action: 'Wait' as const }))

  it('moves a step up', () => {
    expect(moveStep(steps, 1, -1).map((s) => s.key)).toEqual([2, 1, 3])
  })

  it('moves a step down', () => {
    expect(moveStep(steps, 1, 1).map((s) => s.key)).toEqual([1, 3, 2])
  })

  it.each([
    [0, -1],
    [2, 1],
  ] as const)('leaves the list unchanged when step %i moves past the end (%i)', (index, delta) => {
    expect(moveStep(steps, index, delta)).toBe(steps)
  })
})

const { mergeDetections } = require('./runBehaviorDetectors');

// Maps raw 12Labs segments/labels into Batch behaviors.
// Confidence bumps come from strong phrase matches (e.g., "pocket", "refund", "void") and we keep clip-relative bounds intact.
// Batch 3 adds under-scanning flavors: under-ringing, sweethearting, pass-around scanner, high-value not scanned, and void-after-take.

const KEYWORD_MAP = {
  CASH_POCKETING: {
    strong: ['pocket', 'pockets', 'puts cash in pocket', 'places cash in pocket', 'hides cash in pocket'],
    weak: ['cash in hand', 'tucks cash away', 'conceals cash'],
  },
  NO_SALE_CASH_REMOVAL: {
    strong: ['no sale', 'without sale', 'no transaction', 'no customer', 'drawer opened without sale'],
    weak: ['opens register with no one', 'opens till with no purchase'],
  },
  UNACCOUNTED_CASH_REMOVAL: {
    strong: ['cash removed', 'takes money', 'takes cash', 'removes cash from register'],
    weak: ['grabs bills', 'pulls money out', 'collects cash'],
  },
  DRAWER_OPEN_NO_SALE: {
    strong: ['drawer open with no sale', 'opens drawer without sale', 'drawer opened without purchase'],
    weak: ['cash drawer open', 'register drawer open'],
  },
  MULTIPLE_DRAWER_OPEN: {
    strong: ['repeatedly opens drawer', 'opens drawer again', 'drawer opened multiple times'],
    weak: ['drawer opened repeatedly', 'multiple drawer opens'],
  },
  REFUND_FRAUD: {
    strong: ['refund', 'return', 'money back', 'refund issued'],
    weak: ['cash back', 'processes refund', 'refunds customer'],
  },
  FALSE_REFUNDS: {
    strong: ['refund with no customer', 'refund alone', 'refund without customer', 'fake refund', 'no customer present'],
    weak: ['refund no one is there', 'refunds empty counter', 'no customer'],
  },
  EXCESSIVE_REFUNDS: {
    strong: ['multiple refunds', 'repeated refunds', 'many refunds'],
    weak: ['refund pattern', 'too many refunds'],
  },
  SUSPICIOUS_REFUND_PATTERN: {
    strong: ['suspicious refund pattern', 'repeated refund amount', 'rapid refunds'],
    weak: ['refunds close together', 'refund cluster'],
  },
  VOID_AFTER_CUSTOMER_LEAVES: {
    strong: ['void after customer leaves', 'void after customer walks away', 'void after handoff'],
    weak: ['void after transaction', 'void when customer gone'],
  },
  VOID_AFTER_TAKE: {
    strong: ['void after giving items', 'void after handoff', 'void after take'],
    weak: ['cancels after handing items'],
  },
  UNDER_RINGING: {
    strong: ['missed scan', 'not scanned', 'bagged without scan', 'no scan heard'],
    weak: ['items moved without scanning', 'scan missed'],
  },
  SWEETHEARTING: {
    strong: ['gives item without scanning', 'hands over without scan', 'free item', 'friendly exchange without scanning'],
    weak: ['gives free item', 'no scan for friend'],
  },
  PASS_AROUND_SCANNER: {
    strong: ['passes around scanner', 'bypasses scanner', 'around the scanner', 'avoids scanner'],
    weak: ['does not use scanner', 'skips scanner'],
  },
  HIGH_VALUE_ITEM_NOT_SCANNED: {
    strong: ['high value item not scanned', 'expensive item not scanned', 'large box not scanned'],
    weak: ['high value item bypass', 'costly item not scanned'],
  },
  ITEM_CONCEALMENT_EMPLOYEE: {
    strong: ['employee conceals item', 'employee hides item', 'puts item in pocket', 'places item under counter', 'moves item behind register'],
    weak: ['conceals item', 'hides item'],
  },
  ITEM_CONCEALMENT_CUSTOMER: {
    strong: ['customer conceals item', 'customer hides item', 'places item into bag without scanning', 'conceals item in clothing'],
    weak: ['hides item in bag', 'hides item in coat'],
  },
  SUSPICIOUS_ITEM_TRANSFER_EMPLOYEE_TO_EMPLOYEE: {
    strong: ['item passed between employees', 'employee hands item to another employee', 'handoff behind counter'],
    weak: ['item transfer between employees', 'employees exchange item'],
  },
  SUSPICIOUS_BAG_EXCHANGE: {
    strong: ['bag exchange', 'swaps bags', 'hands bag to another person', 'bag passed across counter'],
    weak: ['bag handoff', 'bag swap'],
  },
  SUSPICIOUS_BAG_SIZE_NEAR_POS: {
    strong: ['oversized bag', 'large bag near register', 'bag placed on counter', 'bag positioned to conceal items'],
    weak: ['big bag near pos', 'large backpack near register'],
  },
  CUSTOMER_REACHING_INTO_DRAWER: {
    strong: ['customer reaches into drawer', 'hand inside cash drawer', 'customer reaches behind counter into register'],
    weak: ['customer hand in drawer'],
  },
  NON_EMPLOYEE_BEHIND_COUNTER: {
    strong: ['non-employee behind counter', 'customer behind register', 'unauthorized person behind counter'],
    weak: ['customer behind counter', 'person behind register'],
  },
  MULTIPLE_PEOPLE_BEHIND_COUNTER: {
    strong: ['multiple people behind counter', 'two people behind register', 'crowding behind counter'],
    weak: ['several people behind counter', 'group behind register'],
  },
  UNATTENDED_REGISTER: {
    strong: ['register unattended', 'cash register left unattended', 'no cashier at register'],
    weak: ['unattended register', 'empty register'],
  },
  UNAUTHORIZED_DEVICE_USE: {
    strong: ['person filming register', 'mobile phone recording pos', 'unauthorized device near register'],
    weak: ['recording pos', 'filming register'],
  },
  OBSTRUCTED_CAMERA_VIEW: {
    strong: ['camera view obstructed', 'camera blocked', 'object blocking camera', 'lens covered'],
    weak: ['view blocked', 'camera obscured'],
  },
  CAMERA_TAMPERING: {
    strong: ['camera tampering', 'person touches camera', 'adjusts camera', 'attempts to disable camera'],
    weak: ['touches camera', 'moves camera'],
  },
  LOITERING_AT_POS: {
    strong: ['loitering at register', 'person standing near pos for extended time', 'lingering at checkout'],
    weak: ['loitering near register', 'lingers at pos'],
  },
  CROWDING_AT_POS: {
    strong: ['crowding at register', 'group at pos', 'multiple people around checkout'],
    weak: ['crowding pos', 'many people at register'],
  },
  SUSPICIOUS_ENTRY_EXIT_PATTERN: {
    strong: ['repeated entry and exit', 'suspicious entry exit pattern', 'multiple entries without purchase'],
    weak: ['repeated entry', 'repeated exit'],
  },
  SUSPICIOUS_SELF_CHECKOUT_BEHAVIOR: {
    strong: ['self checkout abuse', 'item not scanned at self checkout', 'bypasses self checkout scanner', 'multiple items passed at self checkout'],
    weak: ['self checkout issue', 'self checkout irregularity'],
  },
  SUSPICIOUS_REGISTER_ACTIVITY: {
    strong: ['suspicious register activity', 'unusual behavior at register', 'irregular register interaction'],
    weak: ['register anomaly', 'register irregularity'],
  },
};

function keywordScore(text = '', behaviorKey = '') {
  if (!text) return { score: 0, matched: [], strong: false };
  const lower = text.toLowerCase();
  const cfg = KEYWORD_MAP[behaviorKey] || {};
  const matched = [];
  let score = 0;
  let strong = false;
  (cfg.strong || []).forEach((kw) => {
    if (lower.includes(kw)) {
      matched.push(kw);
      score += 3;
      strong = true;
    }
  });
  (cfg.weak || []).forEach((kw) => {
    if (lower.includes(kw)) {
      matched.push(kw);
      score += 1;
    }
  });
  return { score, matched, strong };
}

function pickBehaviorForSegment(segText, segBehaviorKey) {
  let best = { behaviorType: null, score: 0, matched: [] };
  Object.keys(KEYWORD_MAP).forEach((behaviorType) => {
    const { score, matched, strong } = keywordScore(segText, behaviorType);
    let adjusted = score;
    if (segBehaviorKey === behaviorType) adjusted += 2;
    if (!adjusted && segBehaviorKey === behaviorType) adjusted = 1;
    // Bias toward FALSE_REFUNDS when refund keywords + no customer
    const lower = segText.toLowerCase();
    if (behaviorType === 'FALSE_REFUNDS' && lower.includes('refund') && (lower.includes('no customer') || lower.includes('alone') || lower.includes('empty counter'))) {
      adjusted += 2;
    }
    if (behaviorType === 'REFUND_FRAUD' && lower.includes('refund') && lower.includes('no customer')) {
      adjusted += 1;
    }
    if ((behaviorType === 'VOID_AFTER_CUSTOMER_LEAVES' || behaviorType === 'VOID_AFTER_TAKE') && lower.includes('void')) {
      adjusted += 1;
    }
    if (behaviorType === 'VOID_AFTER_CUSTOMER_LEAVES' && (lower.includes('leaves') || lower.includes('walks away') || lower.includes('customer gone'))) {
      adjusted += 1;
    }
    if (behaviorType === 'VOID_AFTER_TAKE' && (lower.includes('handoff') || lower.includes('handed') || lower.includes('after giving items'))) {
      adjusted += 1;
    }
    if (behaviorType === 'PASS_AROUND_SCANNER' && (lower.includes('around the scanner') || lower.includes('passes around scanner') || lower.includes('bypasses scanner'))) {
      adjusted += 2;
    }
    if (behaviorType === 'SWEETHEARTING' && lower.includes('gives item without scanning')) {
      adjusted += 1;
    }
    if (behaviorType === 'UNDER_RINGING' && lower.includes('missed scan')) {
      adjusted += 1;
    }
    if (behaviorType === 'HIGH_VALUE_ITEM_NOT_SCANNED' && (lower.includes('high value') || lower.includes('expensive'))) {
      adjusted += 1;
    }
    if (behaviorType === 'ITEM_CONCEALMENT_EMPLOYEE' && (lower.includes('employee') || lower.includes('cashier'))) {
      adjusted += 1;
    }
    if (behaviorType === 'ITEM_CONCEALMENT_CUSTOMER' && lower.includes('customer')) {
      adjusted += 1;
    }
    if (behaviorType === 'SUSPICIOUS_BAG_EXCHANGE' && (lower.includes('bag exchange') || lower.includes('bag swap') || lower.includes('swaps bags'))) {
      adjusted += 2;
    }
    if (behaviorType === 'SUSPICIOUS_BAG_SIZE_NEAR_POS' && (lower.includes('oversized bag') || lower.includes('large bag') || lower.includes('big bag'))) {
      adjusted += 1;
    }
    if (behaviorType === 'CUSTOMER_REACHING_INTO_DRAWER' && (lower.includes('customer reaches into drawer') || lower.includes('hand inside cash drawer') || lower.includes('hand in drawer'))) {
      adjusted += 2;
    }
    if (behaviorType === 'NON_EMPLOYEE_BEHIND_COUNTER' && (lower.includes('non-employee behind counter') || lower.includes('customer behind register') || lower.includes('unauthorized person behind counter'))) {
      adjusted += 2;
    }
    if (behaviorType === 'MULTIPLE_PEOPLE_BEHIND_COUNTER' && (lower.includes('multiple people behind counter') || lower.includes('two people behind register') || lower.includes('crowding behind counter'))) {
      adjusted += 2;
    }
    if (behaviorType === 'UNAUTHORIZED_DEVICE_USE' && (lower.includes('filming register') || lower.includes('recording pos') || lower.includes('recording register') || lower.includes('phone recording'))) {
      adjusted += 2;
    }
    if (behaviorType === 'UNATTENDED_REGISTER' && (lower.includes('register unattended') || lower.includes('unattended register') || lower.includes('no cashier at register'))) {
      adjusted += 1;
    }
    if (behaviorType === 'CAMERA_TAMPERING' && (lower.includes('camera tampering') || lower.includes('touches camera') || lower.includes('adjusts camera'))) {
      adjusted += 2;
    }
    if (behaviorType === 'OBSTRUCTED_CAMERA_VIEW' && (lower.includes('camera view obstructed') || lower.includes('camera blocked') || lower.includes('object blocking camera') || lower.includes('lens covered'))) {
      adjusted += 1;
    }
    if (behaviorType === 'LOITERING_AT_POS' && (lower.includes('loitering') || lower.includes('lingering'))) {
      adjusted += 1;
    }
    if (behaviorType === 'CROWDING_AT_POS' && (lower.includes('crowding') || lower.includes('group at pos') || lower.includes('group at register'))) {
      adjusted += 1;
    }
    if (behaviorType === 'SUSPICIOUS_ENTRY_EXIT_PATTERN' && (lower.includes('repeated entry') || lower.includes('repeated exit') || lower.includes('entry exit pattern'))) {
      adjusted += 1;
    }
    if (behaviorType === 'SUSPICIOUS_SELF_CHECKOUT_BEHAVIOR' && lower.includes('self checkout')) {
      adjusted += 2;
    }
    if (behaviorType === 'SUSPICIOUS_REGISTER_ACTIVITY' && lower.includes('register')) {
      adjusted += 1;
    }
    const cashCue = lower.includes('cash') || lower.includes('money') || lower.includes('bill');
    if (behaviorType === 'CASH_POCKETING') {
      if (cashCue && lower.includes('pocket')) adjusted += 2;
      if (!cashCue) adjusted -= 1;
    }
    if (adjusted > best.score) {
      best = { behaviorType, score: adjusted, matched, strong };
    }
  });
  return best.score > 0 ? best : null;
}

function classify12LabsEventsToBehaviorTypes({
  segments = [],
  summary = '',
  transcript = '',
  labels = [],
} = {}) {
  const textFallback = [summary, transcript, ...(labels || [])].filter(Boolean).join(' ');
  const detections = [];

  (segments || []).forEach((seg, idx) => {
    const segText = [seg.label, seg.notes, textFallback].filter(Boolean).join(' ');
    const selection = pickBehaviorForSegment(segText, seg.behaviorKey);
    if (!selection) return;
    const start = Number(seg.startOffsetSeconds ?? seg.startSeconds ?? 0);
    const endRaw = seg.endOffsetSeconds ?? seg.endSeconds;
    const end = Number.isFinite(Number(endRaw)) ? Number(endRaw) : start + 6;
    const baseConfidence = Number.isFinite(Number(seg.confidence)) ? Number(seg.confidence) : 0.68;
    const confidence = Math.min(0.95, baseConfidence + (selection.strong ? 0.12 : selection.matched.length ? 0.05 : 0));
    const lower = segText.toLowerCase();
    const noCustomer = lower.includes('no customer') || lower.includes('alone') || lower.includes('empty counter');
    const refundCue = lower.includes('refund') || lower.includes('return');
    const voidCue = lower.includes('void') || lower.includes('cancel transaction') || lower.includes('cancel sale');
    const evidence = {
      id: seg.id || `segment-${idx}`,
      behaviorKey: seg.behaviorKey || null,
      label: seg.label || null,
      notes: seg.notes || null,
      keywordsMatched: selection.matched,
      noCustomer,
      drawerOpen: lower.includes('drawer open'),
      refundCue,
      voidCue,
    };
    detections.push({
      behaviorType: selection.behaviorType,
      incidentStartSeconds: start,
      incidentEndSeconds: end,
      confidence,
      source: '12LABS',
      evidence,
    });
  });

  if (!segments.length && textFallback) {
    const selection = pickBehaviorForSegment(textFallback, null);
    if (selection) {
      detections.push({
        behaviorType: selection.behaviorType,
        incidentStartSeconds: 0,
        incidentEndSeconds: 6,
        confidence: selection.matched.length ? 0.72 : 0.6,
        source: '12LABS',
        evidence: {
          keywordsMatched: selection.matched,
          note: 'text-only match',
        },
      });
    }
  }

  return mergeDetections(detections);
}

module.exports = {
  classify12LabsEventsToBehaviorTypes,
  KEYWORD_MAP,
};

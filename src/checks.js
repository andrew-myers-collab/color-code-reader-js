'use strict';

// id -> [severity, short reason used in the spoken failure sentence]
const CHECKS = {
  ENC001: ['error', 'the text is too long'],
  DEC001: ['error', 'the file is not a readable image'],
  DEC002: ['error', 'the start marker was not found'],
  DEC003: ['error', 'the patch layout is not valid'],
  DEC004: ['error', 'the white reference is too dark'],
  DEC005: ['error', 'the length does not fit the strip'],
  DEC006: ['error', 'the checksum does not match'],
  DEC007: ['error', 'the text is not valid UTF-8'],
  DEC010: ['warning', 'a patch has low confidence'],
  DEC011: ['warning', 'the light is strongly uneven'],
};

// Order used to pick the one reason for the spoken sentence.
const SPEAK_ORDER = ['DEC001', 'DEC002', 'DEC003', 'DEC005', 'DEC004', 'DEC006', 'DEC007'];

function make(id, message, patch = null) {
  return { id, severity: CHECKS[id][0], message, patch };
}

function line(f) {
  return `${f.id} ${f.severity}: ${f.message}`;
}

// One check stops the work. Holds the finding.
class CheckError extends Error {
  constructor(finding) {
    super(finding.message);
    this.finding = finding;
  }
}

function speakSentence(findings) {
  const errors = new Set(findings.filter((f) => f.severity === 'error').map((f) => f.id));
  for (const id of SPEAK_ORDER) {
    if (errors.has(id)) return `Could not read the code: ${CHECKS[id][1]}.`;
  }
  return 'Could not read the code.';
}

module.exports = { CHECKS, make, line, CheckError, speakSentence };

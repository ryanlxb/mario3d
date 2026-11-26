// Spec #39 A1 — the player is no longer the six-box v2 figurine; it carries the
// named Mario-style parts the spec lists.
//
// Observable: the GLB scene graph as loaded by the renderer (node names and
// mesh-bearing node count). No implementation module is imported or mocked.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readGlbJson, meshNodeNames } from './glb_helpers.mjs';

// Prefix match so left/right and Mesh suffixes count: Mustache matches
// MustacheL/MustacheR, Glove matches GloveL/GloveR, etc.
const REQUIRED_PARTS = [
  'Head', 'Nose', 'Mustache', 'Cap', 'Brim',
  'Eye', 'Overalls', 'Button', 'Glove', 'Shoe',
];

test('#39 A1: character has the named Mario-style parts, not a box stack', () => {
  const glb = readGlbJson();
  const names = (glb.nodes || []).map((node) => node.name || '');

  for (const part of REQUIRED_PARTS) {
    assert.ok(
      names.some((name) => name.startsWith(part)),
      `spec A1 requires a "${part}*" node; model nodes: ${names.join(', ')}`,
    );
  }

  // Card-meta restates this as a scene-graph assertion: the player mesh must not
  // be a single BoxGeometry.
  const meshNodes = meshNodeNames(glb);
  assert.ok(
    meshNodes.length >= 2,
    `expected at least 2 drawn mesh nodes, got ${meshNodes.length}: ${meshNodes.join(', ')}`,
  );
});

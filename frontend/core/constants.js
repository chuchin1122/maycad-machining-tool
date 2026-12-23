/**
 * Shared coordinate system and profile face numbering conventions.
 * 1:1 port of backend/geometry/constants.py.
 */

export const WORLD_UP_AXIS = 'Y';

// [face_code, normal_axis_key, normal_sign, distance_dim_key, cross_axis_key, cross_dim_key]
export const PROFILE_FACES = [
  ['A', 'axis_x', 1.0, 'section_w', 'axis_z', 'section_h'],
  ['B', 'axis_z', 1.0, 'section_h', 'axis_x', 'section_w'],
  ['C', 'axis_x', -1.0, 'section_w', 'axis_z', 'section_h'],
  ['D', 'axis_z', -1.0, 'section_h', 'axis_x', 'section_w'],
];

export const FACE_CODES = ['A', 'B', 'C', 'D'];
export const DEFAULT_JOINT_TOL_MM = 0.5;
export const NORMAL_PARALLEL_DOT_MAX = -0.95;
export const END_TO_END_AXIS_DOT_MIN = 0.95;
export const PROJECT_SCHEMA_VERSION = '1.0';

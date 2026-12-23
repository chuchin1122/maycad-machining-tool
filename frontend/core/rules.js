/**
 * Inline machining rules & default BOM extras (ported from config/*.json)
 * so the static site has zero relative-path fetch issues on EdgeOne Pages.
 */

export const RULES_CONFIG = {
  schema_version: '1.0',
  rules_version: '2026.12.01-draft',
  safety: {
    min_hole_spacing_mm: 15.0,
  },
  processes: {
    countersunk_long_screw: {
      label: '沉头孔长螺丝',
      color: '#2563eb',
      short_code: 'CS',
      features: [
        { target: 'src', face_selector: 'src_contact_end', op_type: 'end_tap' },
        { target: 'dst', face_selector: 'dst_opposite_face', op_type: 'countersunk_through' },
      ],
      hardware: [{ key: 'long_screw', name: '长螺丝', qty: 1 }],
    },
    through_short_screw_fastener: {
      label: '通孔短螺丝+弹性扣件',
      color: '#f97316',
      short_code: 'TH',
      features: [
        { target: 'src', face_selector: 'src_contact_end', op_type: 'end_tap' },
        { target: 'dst', face_selector: 'dst_opposite_face', op_type: 'through_hole' },
      ],
      hardware: [
        { key: 'short_screw', name: '短螺丝', qty: 1 },
        { key: 'elastic_fastener', name: '弹性扣件', qty: 1 },
      ],
    },
    double_whistle_hole: {
      label: '双面口哨孔+连接件',
      color: '#16a34a',
      short_code: 'WH',
      default_face_pair: 'A+C',
      features: [
        { target: 'src', face_selector: 'src_pair_configurable', op_type: 'whistle_hole' },
      ],
      hardware: [{ key: 'whistle_connector', name: '口哨连接件', qty: 1 }],
    },
  },
  profiles: {
    'PROF40-4040L': {
      countersunk_long_screw: {
        end_tap: { thread: 'M8', depth_mm: 25.0, needs_verification: true },
        countersunk_through: { drill_dia_mm: 9.0, cbore_dia_mm: 15.0, cbore_depth_mm: 9.0, needs_verification: true },
        long_screw: { spec: 'M8×55 内六角', needs_verification: true },
      },
      through_short_screw_fastener: {
        end_tap: { thread: 'M8', depth_mm: 25.0, needs_verification: true },
        through_hole: { drill_dia_mm: 9.0, needs_verification: true },
        short_screw: { spec: 'M8×20', needs_verification: true },
        elastic_fastener: { spec: '40系列 M8', needs_verification: true },
      },
      double_whistle_hole: {
        whistle_hole: { dist_from_end_mm: 33.0, major_dia_mm: 12.0, minor_dia_mm: 6.5, needs_verification: true },
        whistle_connector: { spec: '40系列通用', needs_verification: true },
      },
    },
    4040: {
      countersunk_long_screw: {
        end_tap: { thread: 'M8', depth_mm: 25.0, needs_verification: true },
        countersunk_through: { drill_dia_mm: 9.0, cbore_dia_mm: 15.0, cbore_depth_mm: 9.0, needs_verification: true },
        long_screw: { spec: 'M8×55 内六角', needs_verification: true },
      },
      through_short_screw_fastener: {
        end_tap: { thread: 'M8', depth_mm: 25.0, needs_verification: true },
        through_hole: { drill_dia_mm: 9.0, needs_verification: true },
        short_screw: { spec: 'M8×20', needs_verification: true },
        elastic_fastener: { spec: '40系列 M8', needs_verification: true },
      },
      double_whistle_hole: {
        whistle_hole: { dist_from_end_mm: 33.0, major_dia_mm: 12.0, minor_dia_mm: 6.5, needs_verification: true },
        whistle_connector: { spec: '40系列通用', needs_verification: true },
      },
    },
    3030: {
      countersunk_long_screw: {
        end_tap: { thread: 'M6', depth_mm: 20.0, needs_verification: true },
        countersunk_through: { drill_dia_mm: 6.8, cbore_dia_mm: 12.0, cbore_depth_mm: 7.0, needs_verification: true },
        long_screw: { spec: 'M6×45 内六角', needs_verification: true },
      },
      through_short_screw_fastener: {
        end_tap: { thread: 'M6', depth_mm: 20.0, needs_verification: true },
        through_hole: { drill_dia_mm: 6.8, needs_verification: true },
        short_screw: { spec: 'M6×16', needs_verification: true },
        elastic_fastener: { spec: '30系列 M6', needs_verification: true },
      },
      double_whistle_hole: {
        whistle_hole: { dist_from_end_mm: 25.0, major_dia_mm: 10.0, minor_dia_mm: 5.5, needs_verification: true },
        whistle_connector: { spec: '30系列通用', needs_verification: true },
      },
    },
    2020: {
      countersunk_long_screw: {
        end_tap: { thread: 'M5', depth_mm: 15.0, needs_verification: true },
        countersunk_through: { drill_dia_mm: 5.5, cbore_dia_mm: 10.0, cbore_depth_mm: 5.5, needs_verification: true },
        long_screw: { spec: 'M5×35 内六角', needs_verification: true },
      },
      through_short_screw_fastener: {
        end_tap: { thread: 'M5', depth_mm: 15.0, needs_verification: true },
        through_hole: { drill_dia_mm: 5.5, needs_verification: true },
        short_screw: { spec: 'M5×12', needs_verification: true },
        elastic_fastener: { spec: '20系列 M5', needs_verification: true },
      },
      double_whistle_hole: {
        whistle_hole: { dist_from_end_mm: 18.0, major_dia_mm: 8.0, minor_dia_mm: 4.5, needs_verification: true },
        whistle_connector: { spec: '20系列通用', needs_verification: true },
      },
    },
    default: {
      countersunk_long_screw: {
        end_tap: { thread: 'M8', depth_mm: 25.0, needs_verification: true },
        countersunk_through: { drill_dia_mm: 9.0, cbore_dia_mm: 15.0, cbore_depth_mm: 9.0, needs_verification: true },
        long_screw: { spec: 'M8×55 内六角', needs_verification: true },
      },
      through_short_screw_fastener: {
        end_tap: { thread: 'M8', depth_mm: 25.0, needs_verification: true },
        through_hole: { drill_dia_mm: 9.0, needs_verification: true },
        short_screw: { spec: 'M8×20', needs_verification: true },
        elastic_fastener: { spec: '40系列 M8', needs_verification: true },
      },
      double_whistle_hole: {
        whistle_hole: { dist_from_end_mm: 33.0, major_dia_mm: 12.0, minor_dia_mm: 6.5, needs_verification: true },
        whistle_connector: { spec: '40系列通用', needs_verification: true },
      },
    },
  },
};

export const BOM_EXTRAS_DEFAULT = {
  schema_version: '1.0',
  spare_defaults: {
    long_screw: 1,
    short_screw: 0,
    elastic_fastener: 0,
    whistle_connector: 0,
  },
  extra_items: [
    { key: 'corner_bracket_40', name: '40银白角码', spec: '40×40', unit: '个', qty: 0, multiply_by_sets: true },
    { key: 'bracket_screw', name: '角码配丝', spec: 'M8', unit: '颗', qty: 0, multiply_by_sets: true },
    { key: 'bracket_nut', name: '角码配母', spec: '40系列 M8', unit: '颗', qty: 0, multiply_by_sets: true },
    { key: 'end_cap_40', name: '40顶盖/堵头', spec: '40×40', unit: '个', qty: 0, multiply_by_sets: true },
    { key: 'leveling_foot_40', name: '40脚杯/脚垫', spec: 'M8/40', unit: '个', qty: 0, multiply_by_sets: true },
    { key: 'tool_hex', name: '随货工具', spec: '内六角扳手', unit: '把', qty: 0, multiply_by_sets: false },
  ],
};

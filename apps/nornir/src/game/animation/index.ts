/**
 * The pose core of Nornir's characters (P-051): the rig, clips, blending, IK and the animator
 * that turns what a character does into its skin's matrices. Headless plain numbers; the app
 * loads the skeletons and clips and draws what comes out.
 */
export { actRoles, Acts, ACTS, ACTS_TUNING, isUp, mayAct } from './acts';
export type { Act, ActOptions } from './acts';
export { DIRECTIONS, GAITS, Locomotion, LOCOMOTION_TUNING, contactAt } from './blendspace';
export type { BlendEntry, Direction, Gait, LocomotionClips } from './blendspace';
export {
  buildClip,
  CLIP_FPS,
  detectFootfalls,
  guessImpact,
  makeInPlace,
  measureFootSlide,
  partOf,
  restClip,
} from './clip';
export type {
  AnimClip,
  BuildClipOptions,
  ClipMarkers,
  ClipSource,
  GroundVelocity,
  KeyTrack,
  Striking,
} from './clip';
export { CombatDrive } from './combatDrive';
export type { CombatDriveOptions } from './combatDrive';
export { ControllerDrive, DRIVE_TUNING } from './controllerDrive';
export type { ControllerState, DrawnPose } from './controllerDrive';
export {
  createTwoBoneResult,
  FootIK,
  IK_TUNING,
  Lean,
  LEAN_TUNING,
  LookAt,
  solveTwoBone,
} from './ik';
export type { BodyMotion, FootState, GroundHit, GroundProbe, TwoBoneResult } from './ik';
export { HaftHold } from './haft';
export { Inertializer } from './inertialize';
export { wrapAngle } from './math';
export { gatheredAt, STROKE, strokeOf } from './stroke';
export type { Stroke } from './stroke';
export {
  addAdditive,
  addClip,
  beginBlend,
  blendMasked,
  blendPoses,
  boneMatrix,
  copyPose,
  copyProportions,
  createMask,
  createModelPose,
  createModelTurns,
  createPose,
  createProportions,
  endBlend,
  forwardKinematics,
  modelMatrices,
  sampleClip,
  skinningPalette,
} from './pose';
export type {
  BoneMask,
  BoneProportion,
  ModelPose,
  ModelTurns,
  Pose,
  Proportions,
  ProportionSpec,
} from './pose';
export { REFIT_TUNING, refitClip } from './refit';
export { createRig, DEFAULT_BONE_NAMES, FINGER_ROLES, orderBones, REQUIRED_ROLES } from './rig';
export type { BoneNameTable, BoneRole, Rig, RigData, RigLeg, Side } from './rig';
export {
  CLIP_ROLES,
  ClipSet,
  describeReport,
  EMOTES,
  fightRoles,
  FRENZY,
  HIT_SIDES,
  LIFE_ACTIONS,
  ANIM_SETS,
  OFF_HANDS,
  setOf,
  POSTURES,
  WEAPON_CLASSES,
} from './roles';
export type {
  AnimOffHand,
  AnimSet,
  AnimWeaponClass,
  AttackVariant,
  CastPhase,
  ClipMapping,
  ClipReport,
  ClipRole,
  ClipTable,
  Emote,
  Frenzy,
  HitSide,
  LifeAction,
  Posture,
  RoleSpec,
} from './roles';
export { Spring, springRate } from './spring';
export {
  ACTION_TRANSITIONS,
  ANIMATOR_TUNING,
  BASE_TRANSITIONS,
  CharacterAnimator,
  createDrive,
  WHILE_WALKING,
} from './stateMachine';
export type {
  ActionState,
  ActorDrive,
  AnimatorOptions,
  AnimatorState,
  BaseState,
  Carriage,
  DetailLevel,
  DriveEvent,
} from './stateMachine';

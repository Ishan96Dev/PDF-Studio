import { aiMethods, type AiApi } from './ai'
import { annotateMethods, type AnnotateApi } from './annotate'
import { inspectMethods, type InspectApi } from './inspect'
import { organizeMethods, type OrganizeApi } from './organize'
import { protectMethods, type ProtectApi } from './protect'

export type FeatureApis = {
  organize: OrganizeApi
  annotate: AnnotateApi
  protect: ProtectApi
  inspect: InspectApi
  ai: AiApi
}

export const featureMethods: { [K in keyof FeatureApis]: Record<string, true> } = {
  organize: organizeMethods,
  annotate: annotateMethods,
  protect: protectMethods,
  inspect: inspectMethods,
  ai: aiMethods
}

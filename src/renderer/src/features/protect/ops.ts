// Work of the protect area done in the edit worker: no React, no DOM.
import type { FeatureOps } from '../../edit/types'
import { addImage, addLink, addText, changeImage, listImages, listLinks, removeLink, replaceLine, stamp } from './editops'
import { redact } from './redact'
import { readInfo, removeMetadata, setPassword, unlock } from './security'
import { checkSignatures, sign } from './sign'

export const protectOps: FeatureOps = {
  edits: {
    'protect.setPassword': setPassword,
    'protect.unlock': unlock,
    'protect.removeMetadata': removeMetadata,
    'protect.addText': addText,
    'protect.addImage': addImage,
    'protect.replaceLine': replaceLine,
    'protect.changeImage': changeImage,
    'protect.addLink': addLink,
    'protect.removeLink': removeLink,
    'protect.stamp': stamp
  },
  tasks: {
    'protect.redact': redact,
    'protect.info': readInfo,
    'protect.sign': sign,
    'protect.signatures': checkSignatures,
    'protect.images': listImages,
    'protect.links': listLinks
  }
}

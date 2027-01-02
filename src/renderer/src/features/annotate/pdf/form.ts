// Filling form fields and making new ones. Runs in the worker.
import {
  degrees,
  PDFCheckBox,
  PDFDropdown,
  PDFOptionList,
  PDFRadioGroup,
  PDFTextField,
  type PDFDocument
} from '@cantoo/pdf-lib'
import { NOT_LATIN, isWinAnsi, type FieldValue, type NewField } from '../model'
import { fontsOf } from './write'

export async function fillFields(doc: PDFDocument, values: Record<string, FieldValue>): Promise<void> {
  const form = doc.getForm()
  const font = await fontsOf(doc).plain()
  for (const [name, value] of Object.entries(values)) {
    const field = form.getFieldMaybe(name)
    if (!field) throw new Error(`The field ${name} is no longer in the document.`)
    if (field.isReadOnly()) throw new Error(`The field ${name} is read only.`)
    if (field instanceof PDFCheckBox) {
      if (value) field.check()
      else field.uncheck()
    } else if (field instanceof PDFRadioGroup) {
      const options = field.getOptions()
      // A viewer may name a button by its place in the group.
      const chosen =
        options.find((o) => o === value) ??
        options[field.acroField.getWidgets().findIndex((w) => w.getOnValue()?.decodeText() === value)]
      if (chosen === undefined) field.clear()
      else field.select(chosen)
    } else {
      const chosen = (Array.isArray(value) ? value : [String(value)]).filter(Boolean)
      if (!chosen.every(isWinAnsi)) throw new Error(NOT_LATIN)
      if (field instanceof PDFTextField) {
        const most = field.getMaxLength()
        if (most !== undefined && String(value).length > most) throw new Error(`${name} takes at most ${most} characters.`)
        field.setText(String(value))
      } else if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
        if (chosen.length) field.select(chosen)
        else field.clear()
      } else continue
      field.updateAppearances(font)
    }
  }
}

export function addFields(doc: PDFDocument, fields: NewField[]): void {
  const form = doc.getForm()
  const taken = new Set(form.getFields().map((f) => f.getName()))
  const nameFor = (base: string): string => {
    let i = 1
    while (taken.has(`${base} ${i}`)) i++
    taken.add(`${base} ${i}`)
    return `${base} ${i}`
  }
  for (const { page, rect, type, turn } of fields) {
    const { x, y, w, h } = rect
    // Where the field hangs from, for the way it is turned.
    const place = {
      0: { x, y, width: w, height: h },
      90: { x: x + w, y, width: h, height: w },
      180: { x: x + w, y: y + h, width: w, height: h },
      270: { x, y: y + h, width: h, height: w }
    }[turn]
    // No paint of its own: the line or box printed on the page stays as it is.
    const options = { ...place, rotate: degrees(turn), backgroundColor: undefined, borderColor: undefined, borderWidth: 0 }
    const target = doc.getPage(page - 1)
    if (type === 'checkbox') form.createCheckBox(nameFor('Check')).addToPage(target, options)
    else form.createTextField(nameFor('Field')).addToPage(target, options)
  }
}

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const MARK = 'xinyao-dwg-guard'
const MAX_PROXY_BYTES = 8 * 1024 * 1024
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function patchFile(relativePath, transform) {
  const path = resolve(root, relativePath)
  if (!existsSync(path)) {
    throw new Error(`Missing ${relativePath}; run npm install first.`)
  }
  const original = readFileSync(path, 'utf8')
  if (original.includes(MARK)) return false
  const next = transform(original)
  if (next === original) {
    throw new Error(`No DWG guard edits applied to ${relativePath}`)
  }
  writeFileSync(path, `/* ${MARK} */\n${next}`)
  return true
}

function replaceOnce(text, from, to, label) {
  const index = text.indexOf(from)
  if (index < 0) throw new Error(`Could not find ${label}`)
  if (text.indexOf(from, index + from.length) >= 0) {
    throw new Error(`Found more than one ${label}`)
  }
  return text.slice(0, index) + to + text.slice(index + from.length)
}

function patchLibEntityConverter(text) {
  let next = text
  next = replaceOnce(
    next,
    `    convert(object_ptr) {
        const libredwg = this.libredwg;`,
    `    convert(object_ptr) {
        try {
            return this.convertEntity(object_ptr);
        }
        catch {
            this.unknownEntityCount++;
            return undefined;
        }
    }
    convertEntity(object_ptr) {
        const libredwg = this.libredwg;`,
    'LibreEntityConverter.convert',
  )
  next = replaceOnce(
    next,
    `        const graphicsBytes = libredwg.dwg_entity_get_preview(objectPtr);
        const graphicsDataSize = graphicsBytes?.length ?? 0;
        const entityBytes = libredwg.dwg_entity_proxy_entity_get_entity_data(entity);
        const graphicsData = graphicsBytes
            ? uint8ArrayToHexString(graphicsBytes)
            : undefined;
        const entityData = entityBytes
            ? uint8ArrayToHexString(entityBytes)
            : undefined;
        let linkedObjectIds;
        if (numObjIds > 0) {`,
    `        const graphicsBytesRaw = libredwg.dwg_entity_get_preview(objectPtr);
        const graphicsBytes = graphicsBytesRaw && graphicsBytesRaw.length <= ${MAX_PROXY_BYTES}
            ? graphicsBytesRaw
            : null;
        const graphicsDataSize = graphicsBytes?.length ?? 0;
        const proxyBits = Number(entityDataSize);
        const saneProxyBits = Number.isFinite(proxyBits) && proxyBits >= 0 && proxyBits <= ${MAX_PROXY_BYTES} * 8;
        if (!saneProxyBits) {
            this.unknownEntityCount++;
        }
        const entityBytesRaw = saneProxyBits
            ? libredwg.dwg_entity_proxy_entity_get_entity_data(entity)
            : null;
        const entityBytes = entityBytesRaw && entityBytesRaw.length <= ${MAX_PROXY_BYTES}
            ? entityBytesRaw
            : null;
        const graphicsData = graphicsBytes
            ? uint8ArrayToHexString(graphicsBytes)
            : undefined;
        const entityData = entityBytes
            ? uint8ArrayToHexString(entityBytes)
            : undefined;
        let linkedObjectIds;
        if (numObjIds > 0 && numObjIds <= 100000) {`,
    'convertProxyEntity payload reads',
  )
  next = replaceOnce(
    next,
    `        if (entityDataSize > 0) {
            result.entityDataSize = entityDataSize;
        }`,
    `        if (saneProxyBits && entityDataSize > 0) {
            result.entityDataSize = entityDataSize;
        }`,
    'proxy entityDataSize assignment',
  )
  return next
}

function patchLibConverter(text) {
  return replaceOnce(
    text,
    `        let next = libredwg.get_first_owned_entity(obj);
        while (next) {
            const entity = converter.convert(next);
            if (entity) {
                entity.ownerBlockRecordSoftId = ownerHandle;
                entities.push(entity);
            }
            next = libredwg.get_next_owned_entity(obj, next);
        }`,
    `        let next = libredwg.get_first_owned_entity(obj);
        const seen = new Set();
        while (next) {
            if (seen.has(next)) break;
            seen.add(next);
            try {
                const entity = converter.convert(next);
                if (entity) {
                    entity.ownerBlockRecordSoftId = ownerHandle;
                    entities.push(entity);
                }
            }
            catch {
                converter.unknownEntityCount++;
            }
            next = libredwg.get_next_owned_entity(obj, next);
        }`,
    'convertEntities ownership walk',
  )
}

function patchMinifiedWorker(text) {
  let next = text
  next = replaceOnce(
    next,
    'v=d.dwg_entity_proxy_entity_get_entity_data(t)',
    `v=(()=>{const bits=Number(f);if(!Number.isFinite(bits)||bits<0||bits>${MAX_PROXY_BYTES}*8){this.unknownEntityCount++;return null}const data=d.dwg_entity_proxy_entity_get_entity_data(t);return data&&data.length<=${MAX_PROXY_BYTES}?data:null})()`,
    'worker proxy entity data read',
  )
  next = replaceOnce(
    next,
    'if(T>0){const G=d.dwg_dynapi_entity_data(t,"objids");G&&(m=d.dwg_ptr_to_object_ref_array(G,T).map(k=>It(k.absolute_ref)))}',
    'if(T>0&&T<=1e5){const G=d.dwg_dynapi_entity_data(t,"objids");G&&(m=d.dwg_ptr_to_object_ref_array(G,T).map(k=>It(k.absolute_ref)))}',
    'worker proxy linked ids',
  )
  next = replaceOnce(
    next,
    'f>0&&(N.entityDataSize=f)',
    `f>0&&Number.isFinite(Number(f))&&Number(f)<=${MAX_PROXY_BYTES}*8&&(N.entityDataSize=f)`,
    'worker proxy entityDataSize',
  )
  next = replaceOnce(
    next,
    'convertEntities(t,o){const n=this.libredwg,d=this.entityConverter,_=[];let c=n.get_first_owned_entity(t);for(;c;){const f=d.convert(c);f&&(f.ownerBlockRecordSoftId=o,_.push(f)),c=n.get_next_owned_entity(t,c)}return _}',
    'convertEntities(t,o){const n=this.libredwg,d=this.entityConverter,_=[],seen=new Set;let c=n.get_first_owned_entity(t);for(;c;){if(seen.has(c))break;seen.add(c);try{const f=d.convert(c);f&&(f.ownerBlockRecordSoftId=o,_.push(f))}catch{d.unknownEntityCount++}c=n.get_next_owned_entity(t,c)}return _}',
    'worker convertEntities walk',
  )
  return next
}

function patchPrettyDist(text) {
  let next = text
  next = replaceOnce(
    next,
    `  convert(object_ptr) {
    const libredwg = this.libredwg;`,
    `  convert(object_ptr) {
    try {
      return this.convertEntity(object_ptr);
    } catch {
      this.unknownEntityCount++;
      return undefined;
    }
  }
  convertEntity(object_ptr) {
    const libredwg = this.libredwg;`,
    'dist LibreEntityConverter.convert',
  )
  next = replaceOnce(
    next,
    `    const graphicsBytes = libredwg.dwg_entity_get_preview(objectPtr);
    const graphicsDataSize = (graphicsBytes == null ? void 0 : graphicsBytes.length) ?? 0;
    const entityBytes = libredwg.dwg_entity_proxy_entity_get_entity_data(entity);`,
    `    const graphicsBytesRaw = libredwg.dwg_entity_get_preview(objectPtr);
    const graphicsBytes = graphicsBytesRaw && graphicsBytesRaw.length <= ${MAX_PROXY_BYTES} ? graphicsBytesRaw : null;
    const graphicsDataSize = (graphicsBytes == null ? void 0 : graphicsBytes.length) ?? 0;
    const proxyBits = Number(entityDataSize);
    const saneProxyBits = Number.isFinite(proxyBits) && proxyBits >= 0 && proxyBits <= ${MAX_PROXY_BYTES} * 8;
    if (!saneProxyBits) this.unknownEntityCount++;
    const entityBytesRaw = saneProxyBits ? libredwg.dwg_entity_proxy_entity_get_entity_data(entity) : null;
    const entityBytes = entityBytesRaw && entityBytesRaw.length <= ${MAX_PROXY_BYTES} ? entityBytesRaw : null;`,
    'dist convertProxyEntity payload reads',
  )
  next = replaceOnce(
    next,
    '    if (numObjIds > 0) {',
    '    if (numObjIds > 0 && numObjIds <= 100000) {',
    'dist proxy linked ids',
  )
  next = replaceOnce(
    next,
    `    if (entityDataSize > 0) {
      result.entityDataSize = entityDataSize;
    }`,
    `    if (saneProxyBits && entityDataSize > 0) {
      result.entityDataSize = entityDataSize;
    }`,
    'dist proxy entityDataSize',
  )
  next = replaceOnce(
    next,
    `    let next = libredwg.get_first_owned_entity(obj);
    while (next) {
      const entity = converter.convert(next);
      if (entity) {
        entity.ownerBlockRecordSoftId = ownerHandle;
        entities.push(entity);
      }
      next = libredwg.get_next_owned_entity(obj, next);
    }`,
    `    let next = libredwg.get_first_owned_entity(obj);
    const seen = new Set();
    while (next) {
      if (seen.has(next)) break;
      seen.add(next);
      try {
        const entity = converter.convert(next);
        if (entity) {
          entity.ownerBlockRecordSoftId = ownerHandle;
          entities.push(entity);
        }
      } catch {
        converter.unknownEntityCount++;
      }
      next = libredwg.get_next_owned_entity(obj, next);
    }`,
    'dist convertEntities walk',
  )
  return next
}

const changed = [
  patchFile('node_modules/@mlightcad/libredwg-web/lib/converter/entityConverter.js', patchLibEntityConverter),
  patchFile('node_modules/@mlightcad/libredwg-web/lib/converter/converter.js', patchLibConverter),
  patchFile('node_modules/@mlightcad/libredwg-web/dist/libredwg-web.js', patchPrettyDist),
  patchFile('node_modules/@mlightcad/libredwg-converter/dist/libredwg-parser-worker.js', patchMinifiedWorker),
]
console.log(changed.some(Boolean) ? 'Patched LibreDWG converters for partial DWG open' : 'LibreDWG converters already patched')

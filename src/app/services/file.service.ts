import {Injectable} from '@angular/core';
import {writeFile} from "@tauri-apps/plugin-fs";
import {save} from "@tauri-apps/plugin-dialog";

@Injectable({
  providedIn: 'root'
})
export class FileService {

  async save(name: string, ext: string, content: string | Blob) {

    const path = await save({ defaultPath: `${name}.${ext}`, filters: [{ name: 'file', extensions: [ext] }] })

    if (!path)
      return;

    await writeFile(path, new Uint8Array(content instanceof Blob
      ? await content.arrayBuffer() : new TextEncoder().encode(content)));
  }
}

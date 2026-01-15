import {Injectable} from '@angular/core';
import {TauriService} from "./tauri.service";

@Injectable({
  providedIn: 'root'
})
export class FileService {

  constructor(private readonly tauriService: TauriService) {}

  async save(name: string, ext: string, content: string | Blob) {

    const path = await this.tauriService.openSaveDialog(`${name}.${ext}`, undefined, ext);

    if (!path)
      return;

    await this.tauriService.writeFile(path, new Uint8Array(content instanceof Blob
      ? await content.arrayBuffer() : new TextEncoder().encode(content)));
  }
}

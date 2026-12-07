import { equipmentFromAsciiDxf,equipmentFromDwg } from './electrical-dwg-data.js?v=dxf-1';
const library = new URL('./assets/vendor/libredwg-0.8.4',import.meta.url).href;

self.onmessage = async ({data}) => {
    try {
        if(data.format==='dxf'){
            self.postMessage(equipmentFromAsciiDxf(new TextDecoder().decode(data.buffer)));
            return;
        }
        const {LibreDwg,Dwg_File_Type}=await import(library+'/dist/libredwg-web.js');
        const decoder=await LibreDwg.create(library+'/wasm');
        const pointer=decoder.dwg_read_data(data.buffer,Dwg_File_Type.DWG);
        if (!pointer) throw Error('DWG could not be decoded');
        try {
            const database=decoder.convert(pointer);
            self.postMessage(equipmentFromDwg(database));
        } finally {
            decoder.dwg_free(pointer);
        }
    } catch(error) {
        self.postMessage({error:data.format==='dxf'?error.message:'DWG файлът не можа да се прочете. Провери файла и интернет връзката.'});
    }
};

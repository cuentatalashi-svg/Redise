/**
 * SUPABASE STORAGE HELPER
 * Maneja la subida y descarga de imágenes en Supabase Storage
 * 
 * Estrategia:
 * - Local: Imágenes en base64 (IndexedDB)
 * - Cloud: Imágenes como archivos en Supabase Storage
 */

class SupabaseStorageHelper {
    constructor() {
        this.bucketName = 'paqueteria-images';
        this.initialized = false;
    }

    /**
     * Inicializar bucket de almacenamiento
     * Debe ejecutarse una vez al configurar Supabase
     */
    async initializeBucket() {
        if (!supabase) {
            console.warn('Supabase not initialized');
            return false;
        }

        try {
            // Verificar si el bucket existe
            const { data: buckets, error: listError } = await supabase.storage.listBuckets();

            if (listError) throw listError;

            const bucketExists = buckets.some(b => b.name === this.bucketName);

            if (!bucketExists) {
                // Crear bucket público
                const { data, error } = await supabase.storage.createBucket(this.bucketName, {
                    public: true,
                    fileSizeLimit: 5242880, // 5MB
                    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/jpg']
                });

                if (error) throw error;
                console.log('✅ Storage bucket created:', this.bucketName);
            } else {
                console.log('✅ Storage bucket already exists:', this.bucketName);
            }

            this.initialized = true;
            return true;
        } catch (error) {
            console.error('❌ Error initializing storage bucket:', error);
            return false;
        }
    }

    /**
     * Convertir base64 a Blob
     */
    base64ToBlob(base64String) {
        // Remover el prefijo data:image/...;base64,
        const base64Data = base64String.split(',')[1] || base64String;
        const mimeMatch = base64String.match(/data:([^;]+);/);
        const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

        const byteCharacters = atob(base64Data);
        const byteNumbers = new Array(byteCharacters.length);

        for (let i = 0; i < byteCharacters.length; i++) {
            byteNumbers[i] = byteCharacters.charCodeAt(i);
        }

        const byteArray = new Uint8Array(byteNumbers);
        return new Blob([byteArray], { type: mimeType });
    }

    /**
     * Generar nombre único para archivo
     */
    generateFileName(prefix, extension = 'jpg') {
        const timestamp = Date.now();
        const random = Math.random().toString(36).substring(2, 9);
        return `${prefix}_${timestamp}_${random}.${extension}`;
    }

    /**
     * Subir imagen a Supabase Storage
     * @param {string} base64Image - Imagen en base64
     * @param {string} folder - Carpeta (ej: 'paquetes', 'firmas', 'ids', 'perfiles')
     * @param {string} organizacionId - ID de la organización
     * @returns {Promise<string|null>} URL pública de la imagen o null si falla
     */
    async uploadImage(base64Image, folder, organizacionId) {
        if (!this.initialized) {
            await this.initializeBucket();
        }

        if (!supabase || !base64Image) {
            console.warn('Cannot upload image: Supabase not initialized or no image provided');
            return null;
        }

        try {
            // Convertir base64 a blob
            const blob = this.base64ToBlob(base64Image);

            // Generar nombre de archivo
            const extension = base64Image.includes('png') ? 'png' : 'jpg';
            const fileName = this.generateFileName(folder, extension);

            // Ruta completa: organizacion_id/folder/filename
            const filePath = `${organizacionId}/${folder}/${fileName}`;

            // Subir archivo
            const { data, error } = await supabase.storage
                .from(this.bucketName)
                .upload(filePath, blob, {
                    contentType: blob.type,
                    cacheControl: '3600',
                    upsert: false
                });

            if (error) throw error;

            // Obtener URL pública
            const { data: { publicUrl } } = supabase.storage
                .from(this.bucketName)
                .getPublicUrl(filePath);

            console.log(`✅ Image uploaded: ${filePath}`);
            return publicUrl;
        } catch (error) {
            console.error('❌ Error uploading image:', error);
            return null;
        }
    }

    /**
     * Eliminar imagen de Supabase Storage
     * @param {string} imageUrl - URL de la imagen
     */
    async deleteImage(imageUrl) {
        if (!imageUrl || !imageUrl.includes(this.bucketName)) {
            return false;
        }

        try {
            // Extraer path del archivo de la URL
            const urlParts = imageUrl.split(`${this.bucketName}/`);
            if (urlParts.length < 2) return false;

            const filePath = urlParts[1].split('?')[0]; // Remover query params

            const { error } = await supabase.storage
                .from(this.bucketName)
                .remove([filePath]);

            if (error) throw error;

            console.log(`✅ Image deleted: ${filePath}`);
            return true;
        } catch (error) {
            console.error('❌ Error deleting image:', error);
            return false;
        }
    }

    /**
     * Descargar imagen como base64 (para uso local)
     * @param {string} imageUrl - URL pública de la imagen
     * @returns {Promise<string|null>} Imagen en base64 o null
     */
    async downloadImageAsBase64(imageUrl) {
        if (!imageUrl) return null;

        try {
            const response = await fetch(imageUrl);
            const blob = await response.blob();

            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onloadend = () => resolve(reader.result);
                reader.onerror = reject;
                reader.readAsDataURL(blob);
            });
        } catch (error) {
            console.error('❌ Error downloading image:', error);
            return null;
        }
    }

    /**
     * Subir múltiples imágenes
     * @param {Object} images - Objeto con imágenes { foto: base64, firma: base64, ... }
     * @param {string} organizacionId - ID de la organización
     * @returns {Promise<Object>} Objeto con URLs { foto: url, firma: url, ... }
     */
    async uploadMultipleImages(images, organizacionId) {
        const urls = {};
        const folderMap = {
            foto: 'paquetes',
            firma: 'firmas',
            idFoto: 'ids',
            fotoRecibidoPor: 'perfiles',
            fotoEntregadoPor: 'perfiles'
        };

        for (const [key, base64Image] of Object.entries(images)) {
            if (base64Image && base64Image.startsWith('data:image')) {
                const folder = folderMap[key] || 'otros';
                const url = await this.uploadImage(base64Image, folder, organizacionId);
                if (url) {
                    urls[key] = url;
                }
            }
        }

        return urls;
    }

    /**
     * Limpiar imágenes antiguas de una organización
     * @param {string} organizacionId - ID de la organización
     * @param {number} daysOld - Días de antigüedad (default: 90)
     */
    async cleanOldImages(organizacionId, daysOld = 90) {
        try {
            const { data: files, error } = await supabase.storage
                .from(this.bucketName)
                .list(`${organizacionId}/`, {
                    limit: 1000,
                    sortBy: { column: 'created_at', order: 'asc' }
                });

            if (error) throw error;

            const cutoffDate = new Date();
            cutoffDate.setDate(cutoffDate.getDate() - daysOld);

            const filesToDelete = files
                .filter(file => new Date(file.created_at) < cutoffDate)
                .map(file => `${organizacionId}/${file.name}`);

            if (filesToDelete.length > 0) {
                const { error: deleteError } = await supabase.storage
                    .from(this.bucketName)
                    .remove(filesToDelete);

                if (deleteError) throw deleteError;

                console.log(`✅ Cleaned ${filesToDelete.length} old images`);
            }

            return filesToDelete.length;
        } catch (error) {
            console.error('❌ Error cleaning old images:', error);
            return 0;
        }
    }
}

// Instancia global
const storageHelper = new SupabaseStorageHelper();

// Exponer para debugging
window.storageHelper = storageHelper;

// Auto-inicializar cuando Supabase esté listo
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        setTimeout(() => storageHelper.initializeBucket(), 1000);
    });
} else {
    setTimeout(() => storageHelper.initializeBucket(), 1000);
}

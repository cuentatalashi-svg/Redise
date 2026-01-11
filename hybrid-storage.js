/**
 * CAPA DE ALMACENAMIENTO HÍBRIDO
 * Maneja sincronización entre IndexedDB (local) y Supabase (nube)
 * Arquitectura: Offline-First con sincronización automática
 */

class HybridStorage {
    constructor() {
        this.isOnline = navigator.onLine;
        this.syncQueue = [];
        this.lastSyncTime = this.loadLastSyncTime();
        this.isSyncing = false;
        this.currentUser = null;
        this.currentOrganization = null;

        // Cargar cola de sincronización pendiente
        this.loadSyncQueue();

        // Escuchar cambios de conectividad
        window.addEventListener('online', () => this.handleOnline());
        window.addEventListener('offline', () => this.handleOffline());

        // Sincronización periódica cada 5 minutos si hay conexión
        setInterval(() => {
            if (this.isOnline && !this.isSyncing) {
                this.syncAll();
            }
        }, 5 * 60 * 1000);

        console.log('🔄 HybridStorage initialized - Offline-first mode');
    }

    // ===== AUTENTICACIÓN Y USUARIO =====

    async getCurrentUser() {
        if (this.currentUser) return this.currentUser;

        if (!supabase) {
            console.warn('Supabase not initialized, using local storage only');
            return null;
        }

        try {
            const { data: { user }, error } = await supabase.auth.getUser();
            if (error || !user) return null;

            // Obtener perfil completo con organización
            const { data: profile } = await supabase
                .from('profiles')
                .select('*, organizaciones(*)')
                .eq('id', user.id)
                .single();

            if (profile) {
                this.currentUser = profile;
                this.currentOrganization = profile.organizaciones;
            }

            return this.currentUser;
        } catch (error) {
            console.error('Error getting current user:', error);
            return null;
        }
    }

    async setCurrentUser(user, organization) {
        this.currentUser = user;
        this.currentOrganization = organization;
    }

    // ===== OPERACIONES CRUD HÍBRIDAS =====

    async addItem(storeName, data) {
        // 1. Guardar en IndexedDB primero (offline-first)
        const enrichedData = {
            ...data,
            created_at: data.created_at || Date.now(),
            updated_at: Date.now(),
            sync_status: 'pending',
            organizacion_id: this.currentOrganization?.id
        };

        const localId = await addItem(storeName, enrichedData);

        // 2. Intentar sincronizar con Supabase si hay conexión
        if (this.isOnline && supabase) {
            try {
                const cloudData = await this.prepareForCloud(enrichedData);
                const { data: inserted, error } = await supabase
                    .from(storeName)
                    .insert([cloudData])
                    .select()
                    .single();

                if (!error && inserted) {
                    // Actualizar con ID de la nube y marcar como sincronizado
                    await putItem(storeName, {
                        ...enrichedData,
                        id: localId,
                        cloud_id: inserted.id,
                        sync_status: 'synced'
                    });
                    console.log(`✅ ${storeName} synced to cloud:`, inserted.id);
                } else {
                    throw error;
                }
            } catch (err) {
                console.warn(`⚠️ Failed to sync ${storeName}, adding to queue:`, err);
                this.addToSyncQueue('insert', storeName, { ...enrichedData, id: localId });
            }
        } else {
            // Sin conexión, agregar a cola
            this.addToSyncQueue('insert', storeName, { ...enrichedData, id: localId });
        }

        return localId;
    }

    async updateItem(storeName, data) {
        // 1. Actualizar en IndexedDB
        const enrichedData = {
            ...data,
            updated_at: Date.now(),
            sync_status: 'pending'
        };

        await putItem(storeName, enrichedData);

        // 2. Sincronizar con Supabase
        if (this.isOnline && supabase && data.cloud_id) {
            try {
                const cloudData = await this.prepareForCloud(enrichedData);
                const { error } = await supabase
                    .from(storeName)
                    .update(cloudData)
                    .eq('id', data.cloud_id);

                if (!error) {
                    await putItem(storeName, { ...enrichedData, sync_status: 'synced' });
                    console.log(`✅ ${storeName} updated in cloud:`, data.cloud_id);
                } else {
                    throw error;
                }
            } catch (err) {
                console.warn(`⚠️ Failed to update ${storeName}, adding to queue:`, err);
                this.addToSyncQueue('update', storeName, enrichedData);
            }
        } else {
            this.addToSyncQueue('update', storeName, enrichedData);
        }
    }

    async deleteItem(storeName, id) {
        // Soft delete: marcar como eliminado pero no borrar
        const item = await getByKey(storeName, id);
        if (item) {
            const deletedItem = {
                ...item,
                deleted_at: Date.now(),
                updated_at: Date.now(),
                sync_status: 'pending'
            };

            await putItem(storeName, deletedItem);

            // Sincronizar con Supabase
            if (this.isOnline && supabase && item.cloud_id) {
                try {
                    const { error } = await supabase
                        .from(storeName)
                        .update({ deleted_at: new Date().toISOString() })
                        .eq('id', item.cloud_id);

                    if (!error) {
                        await putItem(storeName, { ...deletedItem, sync_status: 'synced' });
                        console.log(`✅ ${storeName} deleted in cloud:`, item.cloud_id);
                    } else {
                        throw error;
                    }
                } catch (err) {
                    console.warn(`⚠️ Failed to delete ${storeName}, adding to queue:`, err);
                    this.addToSyncQueue('delete', storeName, deletedItem);
                }
            } else {
                this.addToSyncQueue('delete', storeName, deletedItem);
            }
        }
    }

    async getAll(storeName) {
        // Siempre leer de IndexedDB (offline-first)
        const localData = await getAll(storeName);

        // Filtrar elementos eliminados
        return localData.filter(item => !item.deleted_at);
    }

    async getByKey(storeName, id) {
        const item = await getByKey(storeName, id);
        return item && !item.deleted_at ? item : null;
    }

    // ===== SINCRONIZACIÓN =====

    async syncAll(showNotification = false) {
        if (!this.isOnline || !supabase) {
            console.log('⏸️ Sync skipped: offline or Supabase not configured');
            return { success: false, reason: 'offline' };
        }

        if (this.isSyncing) {
            console.log('⏸️ Sync already in progress');
            return { success: false, reason: 'already_syncing' };
        }

        this.isSyncing = true;
        console.log('🔄 Starting full synchronization...');

        try {
            // 1. Verificar autenticación
            const user = await this.getCurrentUser();
            if (!user) {
                console.log('⏸️ No authenticated user, skipping cloud sync');
                this.isSyncing = false;
                return { success: false, reason: 'not_authenticated' };
            }

            // 2. Sincronizar cola pendiente (local → cloud)
            await this.processSyncQueue();

            // 3. Sincronizar datos desde la nube (cloud → local)
            await this.syncFromCloud('paquetes');
            await this.syncFromCloud('domicilios');
            await this.syncFromCloud('historial');

            // 4. Actualizar timestamp de última sincronización
            this.lastSyncTime = Date.now();
            this.saveLastSyncTime();

            this.isSyncing = false;
            console.log('✅ Synchronization completed successfully');

            return {
                success: true,
                time: this.lastSyncTime,
                timestamp: new Date(this.lastSyncTime).toLocaleString()
            };
        } catch (error) {
            this.isSyncing = false;
            console.error('❌ Synchronization error:', error);
            return { success: false, error: error.message };
        }
    }

    async syncFromCloud(storeName) {
        if (!this.currentOrganization) {
            console.log(`⏸️ No organization set, skipping ${storeName} sync from cloud`);
            return;
        }

        // Obtener última fecha de sincronización
        const lastSync = this.lastSyncTime
            ? new Date(this.lastSyncTime).toISOString()
            : new Date(0).toISOString();

        console.log(`📥 Syncing ${storeName} from cloud (since ${lastSync})...`);

        try {
            // Obtener datos actualizados desde la nube
            const { data: cloudData, error } = await supabase
                .from(storeName)
                .select('*')
                .eq('organizacion_id', this.currentOrganization.id)
                .gte('updated_at', lastSync)
                .order('updated_at', { ascending: false });

            if (error) throw error;

            if (!cloudData || cloudData.length === 0) {
                console.log(`  ℹ️ No new ${storeName} from cloud`);
                return;
            }

            console.log(`  📦 Found ${cloudData.length} ${storeName} to sync`);

            // Actualizar IndexedDB con datos de la nube
            for (const cloudItem of cloudData) {
                const localItem = await this.findLocalByCloudId(storeName, cloudItem.id);

                if (localItem) {
                    // Existe localmente, resolver conflictos
                    const resolved = this.resolveConflict(localItem, cloudItem);
                    await putItem(storeName, resolved);
                } else {
                    // Nuevo item de la nube, agregarlo localmente
                    const localData = await this.prepareForLocal(cloudItem);
                    await addItem(storeName, localData);
                }
            }

            console.log(`  ✅ ${storeName} synced from cloud`);
        } catch (error) {
            console.error(`  ❌ Error syncing ${storeName} from cloud:`, error);
            throw error;
        }
    }

    async processSyncQueue() {
        if (this.syncQueue.length === 0) {
            console.log('  ℹ️ Sync queue is empty');
            return;
        }

        console.log(`📤 Processing sync queue (${this.syncQueue.length} items)...`);

        const failedItems = [];

        while (this.syncQueue.length > 0) {
            const operation = this.syncQueue.shift();

            try {
                const cloudData = await this.prepareForCloud(operation.data);

                switch (operation.type) {
                    case 'insert':
                        const { data: inserted, error: insertError } = await supabase
                            .from(operation.storeName)
                            .insert([cloudData])
                            .select()
                            .single();

                        if (insertError) throw insertError;

                        // Actualizar con cloud_id
                        if (inserted && operation.data.id) {
                            await putItem(operation.storeName, {
                                ...operation.data,
                                cloud_id: inserted.id,
                                sync_status: 'synced'
                            });
                        }
                        break;

                    case 'update':
                        if (!operation.data.cloud_id) {
                            console.warn('  ⚠️ Cannot update: missing cloud_id');
                            break;
                        }

                        const { error: updateError } = await supabase
                            .from(operation.storeName)
                            .update(cloudData)
                            .eq('id', operation.data.cloud_id);

                        if (updateError) throw updateError;

                        // Marcar como sincronizado
                        if (operation.data.id) {
                            await putItem(operation.storeName, {
                                ...operation.data,
                                sync_status: 'synced'
                            });
                        }
                        break;

                    case 'delete':
                        if (!operation.data.cloud_id) {
                            console.warn('  ⚠️ Cannot delete: missing cloud_id');
                            break;
                        }

                        const { error: deleteError } = await supabase
                            .from(operation.storeName)
                            .update({ deleted_at: new Date().toISOString() })
                            .eq('id', operation.data.cloud_id);

                        if (deleteError) throw deleteError;

                        // Marcar como sincronizado
                        if (operation.data.id) {
                            await putItem(operation.storeName, {
                                ...operation.data,
                                sync_status: 'synced'
                            });
                        }
                        break;
                }

                console.log(`  ✅ Synced ${operation.type} ${operation.storeName}`);
            } catch (err) {
                console.error(`  ❌ Failed to sync ${operation.type} ${operation.storeName}:`, err);
                // Volver a agregar a la cola
                failedItems.push(operation);
            }
        }

        // Re-agregar items fallidos a la cola
        this.syncQueue = [...failedItems, ...this.syncQueue];
        this.saveSyncQueue();

        if (failedItems.length > 0) {
            console.warn(`  ⚠️ ${failedItems.length} items failed to sync, will retry later`);
        }
    }

    // ===== RESOLUCIÓN DE CONFLICTOS =====

    resolveConflict(localItem, cloudItem) {
        // Estrategia: El más reciente gana (Last Write Wins)
        const localTime = new Date(localItem.updated_at || localItem.created_at || 0);
        const cloudTime = new Date(cloudItem.updated_at || cloudItem.created_at || 0);

        console.log(`  🔀 Resolving conflict for item ${localItem.id}:`);
        console.log(`     Local: ${localTime.toISOString()}`);
        console.log(`     Cloud: ${cloudTime.toISOString()}`);

        if (localTime > cloudTime) {
            // Local es más reciente, mantener local pero actualizar cloud_id
            console.log(`     ✅ Keeping local version (newer)`);
            return {
                ...localItem,
                cloud_id: cloudItem.id,
                sync_status: 'pending' // Necesita sincronizarse a la nube
            };
        } else {
            // Cloud es más reciente, usar cloud
            console.log(`     ✅ Using cloud version (newer)`);
            const localData = this.prepareForLocal(cloudItem);
            return {
                ...localData,
                id: localItem.id, // Mantener ID local
                cloud_id: cloudItem.id,
                sync_status: 'synced'
            };
        }
    }

    // ===== UTILIDADES =====

    async prepareForCloud(data) {
        // Convertir timestamps de número a ISO string para Supabase
        const cloudData = { ...data };

        // Remover campos que no van a la nube
        delete cloudData.id; // ID local
        delete cloudData.sync_status;

        // ===== MANEJO DE IMÁGENES =====
        // Subir imágenes a Supabase Storage y reemplazar base64 con URLs
        if (this.isOnline && storageHelper && this.currentOrganization) {
            const imageFields = ['foto', 'firma', 'idFoto', 'fotoRecibidoPor', 'fotoEntregadoPor'];

            for (const field of imageFields) {
                if (cloudData[field] && cloudData[field].startsWith('data:image')) {
                    // Es una imagen en base64, subirla a Storage
                    const folderMap = {
                        foto: 'paquetes',
                        firma: 'firmas',
                        idFoto: 'ids',
                        fotoRecibidoPor: 'perfiles',
                        fotoEntregadoPor: 'perfiles'
                    };

                    const folder = folderMap[field] || 'otros';
                    const imageUrl = await storageHelper.uploadImage(
                        cloudData[field],
                        folder,
                        this.currentOrganization.id
                    );

                    if (imageUrl) {
                        // Reemplazar base64 con URL
                        cloudData[field] = imageUrl;
                        console.log(`  📸 Uploaded ${field} to Storage`);
                    } else {
                        // Si falla la subida, remover el campo para no enviar base64
                        console.warn(`  ⚠️ Failed to upload ${field}, removing from cloud data`);
                        delete cloudData[field];
                    }
                }
            }
        }

        // Convertir timestamps
        if (cloudData.created_at && typeof cloudData.created_at === 'number') {
            cloudData.created_at = new Date(cloudData.created_at).toISOString();
        }
        if (cloudData.updated_at && typeof cloudData.updated_at === 'number') {
            cloudData.updated_at = new Date(cloudData.updated_at).toISOString();
        }
        if (cloudData.deleted_at && typeof cloudData.deleted_at === 'number') {
            cloudData.deleted_at = new Date(cloudData.deleted_at).toISOString();
        }
        if (cloudData.entregado_en && typeof cloudData.entregado_en === 'number') {
            cloudData.entregado_en = new Date(cloudData.entregado_en).toISOString();
        }
        if (cloudData.fecha && typeof cloudData.fecha === 'number') {
            cloudData.fecha = new Date(cloudData.fecha).toISOString();
        }

        return cloudData;
    }

    async prepareForLocal(cloudData) {
        // Convertir timestamps de ISO string a número para IndexedDB
        const localData = { ...cloudData };

        // Guardar cloud_id
        localData.cloud_id = cloudData.id;
        delete localData.id; // Remover ID de la nube, se generará uno local

        // ===== MANEJO DE IMÁGENES =====
        // Descargar imágenes de URLs y convertir a base64 para almacenamiento local
        if (storageHelper) {
            const imageFields = ['foto', 'firma', 'idFoto', 'fotoRecibidoPor', 'fotoEntregadoPor'];

            for (const field of imageFields) {
                if (localData[field] && localData[field].startsWith('http')) {
                    // Es una URL, descargar como base64
                    try {
                        const base64Image = await storageHelper.downloadImageAsBase64(localData[field]);
                        if (base64Image) {
                            localData[field] = base64Image;
                            console.log(`  📥 Downloaded ${field} from Storage`);
                        }
                    } catch (error) {
                        console.warn(`  ⚠️ Failed to download ${field}:`, error);
                        // Mantener URL si falla la descarga
                    }
                }
            }
        }

        // Convertir timestamps
        if (localData.created_at) {
            localData.created_at = new Date(localData.created_at).getTime();
        }
        if (localData.updated_at) {
            localData.updated_at = new Date(localData.updated_at).getTime();
        }
        if (localData.deleted_at) {
            localData.deleted_at = new Date(localData.deleted_at).getTime();
        }
        if (localData.entregado_en) {
            localData.entregado_en = new Date(localData.entregado_en).getTime();
        }
        if (localData.fecha) {
            localData.fecha = new Date(localData.fecha).getTime();
        }

        localData.sync_status = 'synced';

        return localData;
    }

    addToSyncQueue(type, storeName, data) {
        this.syncQueue.push({
            type,
            storeName,
            data,
            timestamp: Date.now()
        });
        this.saveSyncQueue();
        console.log(`📝 Added to sync queue: ${type} ${storeName}`);
    }

    saveSyncQueue() {
        try {
            localStorage.setItem('hybrid_sync_queue', JSON.stringify(this.syncQueue));
        } catch (error) {
            console.error('Error saving sync queue:', error);
        }
    }

    loadSyncQueue() {
        try {
            const saved = localStorage.getItem('hybrid_sync_queue');
            if (saved) {
                this.syncQueue = JSON.parse(saved);
                console.log(`📋 Loaded ${this.syncQueue.length} items from sync queue`);
            }
        } catch (error) {
            console.error('Error loading sync queue:', error);
            this.syncQueue = [];
        }
    }

    saveLastSyncTime() {
        try {
            localStorage.setItem('hybrid_last_sync', this.lastSyncTime.toString());
        } catch (error) {
            console.error('Error saving last sync time:', error);
        }
    }

    loadLastSyncTime() {
        try {
            const saved = localStorage.getItem('hybrid_last_sync');
            return saved ? parseInt(saved, 10) : null;
        } catch (error) {
            console.error('Error loading last sync time:', error);
            return null;
        }
    }

    async findLocalByCloudId(storeName, cloudId) {
        const items = await getAll(storeName);
        return items.find(item => item.cloud_id === cloudId);
    }

    handleOnline() {
        this.isOnline = true;
        console.log('🌐 Connection restored, starting sync...');
        // Sincronizar después de un pequeño delay
        setTimeout(() => this.syncAll(true), 2000);
    }

    handleOffline() {
        this.isOnline = false;
        console.log('📴 Offline mode activated');
    }

    getSyncStatus() {
        return {
            isOnline: this.isOnline,
            isSyncing: this.isSyncing,
            queueLength: this.syncQueue.length,
            lastSyncTime: this.lastSyncTime,
            lastSyncFormatted: this.lastSyncTime
                ? new Date(this.lastSyncTime).toLocaleString()
                : 'Never'
        };
    }
}

// Instancia global
const hybridStorage = new HybridStorage();

// Exponer para debugging
window.hybridStorage = hybridStorage;

-- =====================================================
-- SCHEMA DE BASE DE DATOS PARA SUPABASE
-- Sistema Multi-Admin de Gestión de Paquetería
-- =====================================================

-- Habilitar extensiones necesarias
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- =====================================================
-- TABLA: organizaciones
-- Cada admin tiene su propia organización
-- =====================================================
CREATE TABLE public.organizaciones (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  nombre TEXT NOT NULL,
  direccion TEXT,
  telefono TEXT,
  email TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- =====================================================
-- TABLA: profiles
-- Extiende auth.users de Supabase
-- Incluye admins y guardias
-- =====================================================
CREATE TABLE public.profiles (
  id UUID REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
  nombre TEXT NOT NULL,
  usuario TEXT UNIQUE NOT NULL,
  rol TEXT NOT NULL DEFAULT 'guardia' CHECK (rol IN ('admin', 'guardia')),
  foto TEXT,
  organizacion_id UUID REFERENCES organizaciones(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- =====================================================
-- TABLA: domicilios
-- Domicilios por organización
-- =====================================================
CREATE TABLE public.domicilios (
  id BIGSERIAL PRIMARY KEY,
  calle TEXT NOT NULL,
  residentes TEXT[] NOT NULL DEFAULT '{}',
  nota TEXT,
  telefono TEXT,
  organizacion_id UUID REFERENCES organizaciones(id) ON DELETE CASCADE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

-- =====================================================
-- TABLA: paquetes
-- Paquetes por organización
-- =====================================================
CREATE TABLE public.paquetes (
  id BIGSERIAL PRIMARY KEY,
  guia TEXT NOT NULL,
  nombre TEXT NOT NULL,
  paqueteria TEXT,
  domicilio TEXT,
  foto TEXT,
  estado TEXT DEFAULT 'en_caseta' CHECK (estado IN ('en_caseta', 'entregado')),
  comentarios TEXT,
  entrega_a TEXT,
  
  -- Información de recepción
  recibido_por TEXT,
  foto_recibido_por TEXT,
  
  -- Información de entrega
  entregado_por TEXT,
  foto_entregado_por TEXT,
  entregado_en TIMESTAMPTZ,
  firma TEXT,
  id_foto TEXT,
  
  -- Organización
  organizacion_id UUID REFERENCES organizaciones(id) ON DELETE CASCADE NOT NULL,
  
  -- Timestamps
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  
  -- Constraint: guía única por organización
  UNIQUE(guia, organizacion_id)
);

-- =====================================================
-- TABLA: historial
-- Registro de cambios de estado de paquetes
-- =====================================================
CREATE TABLE public.historial (
  id BIGSERIAL PRIMARY KEY,
  paquete_id BIGINT REFERENCES paquetes(id) ON DELETE CASCADE,
  estado TEXT NOT NULL,
  usuario TEXT NOT NULL,
  fecha TIMESTAMPTZ NOT NULL,
  nota TEXT,
  organizacion_id UUID REFERENCES organizaciones(id) ON DELETE CASCADE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- =====================================================
-- ÍNDICES PARA MEJOR PERFORMANCE
-- =====================================================

-- Índices para paquetes
CREATE INDEX idx_paquetes_estado ON paquetes(estado) WHERE deleted_at IS NULL;
CREATE INDEX idx_paquetes_organizacion ON paquetes(organizacion_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_paquetes_created ON paquetes(created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_paquetes_guia ON paquetes(guia) WHERE deleted_at IS NULL;
CREATE INDEX idx_paquetes_updated ON paquetes(updated_at DESC);

-- Índices para domicilios
CREATE INDEX idx_domicilios_organizacion ON domicilios(organizacion_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_domicilios_updated ON domicilios(updated_at DESC);

-- Índices para historial
CREATE INDEX idx_historial_paquete ON historial(paquete_id);
CREATE INDEX idx_historial_organizacion ON historial(organizacion_id);
CREATE INDEX idx_historial_fecha ON historial(fecha DESC);

-- Índices para profiles
CREATE INDEX idx_profiles_organizacion ON profiles(organizacion_id);
CREATE INDEX idx_profiles_rol ON profiles(rol);

-- =====================================================
-- ROW LEVEL SECURITY (RLS)
-- Asegura que cada organización solo vea sus datos
-- =====================================================

-- Habilitar RLS en todas las tablas
ALTER TABLE organizaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE domicilios ENABLE ROW LEVEL SECURITY;
ALTER TABLE paquetes ENABLE ROW LEVEL SECURITY;
ALTER TABLE historial ENABLE ROW LEVEL SECURITY;

-- =====================================================
-- POLÍTICAS DE SEGURIDAD: organizaciones
-- =====================================================

-- Los usuarios pueden ver su propia organización
CREATE POLICY "Users can view own organization"
  ON organizaciones FOR SELECT
  USING (
    id IN (
      SELECT organizacion_id FROM profiles WHERE id = auth.uid()
    )
  );

-- Solo admins pueden actualizar su organización
CREATE POLICY "Admins can update own organization"
  ON organizaciones FOR UPDATE
  USING (
    id IN (
      SELECT organizacion_id FROM profiles 
      WHERE id = auth.uid() AND rol = 'admin'
    )
  );

-- =====================================================
-- POLÍTICAS DE SEGURIDAD: profiles
-- =====================================================

-- Los usuarios pueden ver su propio perfil
CREATE POLICY "Users can view own profile"
  ON profiles FOR SELECT
  USING (id = auth.uid());

-- Los usuarios pueden ver perfiles de su organización
CREATE POLICY "Users can view org profiles"
  ON profiles FOR SELECT
  USING (
    organizacion_id IN (
      SELECT organizacion_id FROM profiles WHERE id = auth.uid()
    )
  );

-- Los usuarios pueden actualizar su propio perfil
CREATE POLICY "Users can update own profile"
  ON profiles FOR UPDATE
  USING (id = auth.uid());

-- Solo admins pueden insertar nuevos usuarios (guardias)
CREATE POLICY "Admins can insert users"
  ON profiles FOR INSERT
  WITH CHECK (
    organizacion_id IN (
      SELECT organizacion_id FROM profiles 
      WHERE id = auth.uid() AND rol = 'admin'
    )
  );

-- =====================================================
-- POLÍTICAS DE SEGURIDAD: domicilios
-- =====================================================

-- Los usuarios pueden ver domicilios de su organización
CREATE POLICY "Users can view org domicilios"
  ON domicilios FOR SELECT
  USING (
    organizacion_id IN (
      SELECT organizacion_id FROM profiles WHERE id = auth.uid()
    )
  );

-- Los usuarios pueden insertar domicilios en su organización
CREATE POLICY "Users can insert org domicilios"
  ON domicilios FOR INSERT
  WITH CHECK (
    organizacion_id IN (
      SELECT organizacion_id FROM profiles WHERE id = auth.uid()
    )
  );

-- Los usuarios pueden actualizar domicilios de su organización
CREATE POLICY "Users can update org domicilios"
  ON domicilios FOR UPDATE
  USING (
    organizacion_id IN (
      SELECT organizacion_id FROM profiles WHERE id = auth.uid()
    )
  );

-- =====================================================
-- POLÍTICAS DE SEGURIDAD: paquetes
-- =====================================================

-- Los usuarios pueden ver paquetes de su organización
CREATE POLICY "Users can view org paquetes"
  ON paquetes FOR SELECT
  USING (
    organizacion_id IN (
      SELECT organizacion_id FROM profiles WHERE id = auth.uid()
    )
  );

-- Los usuarios pueden insertar paquetes en su organización
CREATE POLICY "Users can insert org paquetes"
  ON paquetes FOR INSERT
  WITH CHECK (
    organizacion_id IN (
      SELECT organizacion_id FROM profiles WHERE id = auth.uid()
    )
  );

-- Los usuarios pueden actualizar paquetes de su organización
CREATE POLICY "Users can update org paquetes"
  ON paquetes FOR UPDATE
  USING (
    organizacion_id IN (
      SELECT organizacion_id FROM profiles WHERE id = auth.uid()
    )
  );

-- =====================================================
-- POLÍTICAS DE SEGURIDAD: historial
-- =====================================================

-- Los usuarios pueden ver historial de su organización
CREATE POLICY "Users can view org historial"
  ON historial FOR SELECT
  USING (
    organizacion_id IN (
      SELECT organizacion_id FROM profiles WHERE id = auth.uid()
    )
  );

-- Los usuarios pueden insertar historial en su organización
CREATE POLICY "Users can insert org historial"
  ON historial FOR INSERT
  WITH CHECK (
    organizacion_id IN (
      SELECT organizacion_id FROM profiles WHERE id = auth.uid()
    )
  );

-- =====================================================
-- TRIGGERS PARA UPDATED_AT
-- =====================================================

-- Función para actualizar updated_at automáticamente
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger para organizaciones
CREATE TRIGGER update_organizaciones_updated_at
  BEFORE UPDATE ON organizaciones
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- Trigger para profiles
CREATE TRIGGER update_profiles_updated_at
  BEFORE UPDATE ON profiles
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- Trigger para domicilios
CREATE TRIGGER update_domicilios_updated_at
  BEFORE UPDATE ON domicilios
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- Trigger para paquetes
CREATE TRIGGER update_paquetes_updated_at
  BEFORE UPDATE ON paquetes
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- =====================================================
-- FUNCIÓN: Crear perfil automáticamente al registrarse
-- =====================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, nombre, usuario, rol)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'nombre', NEW.email),
    COALESCE(NEW.raw_user_meta_data->>'usuario', NEW.email),
    COALESCE(NEW.raw_user_meta_data->>'rol', 'guardia')
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Trigger para crear perfil automáticamente
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- =====================================================
-- DATOS DE EJEMPLO (OPCIONAL - COMENTAR SI NO SE NECESITA)
-- =====================================================

-- Crear organización de ejemplo
-- INSERT INTO organizaciones (nombre, direccion, email)
-- VALUES ('Residencial Las Flores', 'Av. Principal 123', 'admin@lasflores.com');

-- =====================================================
-- COMENTARIOS Y DOCUMENTACIÓN
-- =====================================================

COMMENT ON TABLE organizaciones IS 'Organizaciones/condominios. Cada admin gestiona una organización.';
COMMENT ON TABLE profiles IS 'Perfiles de usuarios (admins y guardias) extendiendo auth.users';
COMMENT ON TABLE domicilios IS 'Domicilios dentro de cada organización';
COMMENT ON TABLE paquetes IS 'Paquetes recibidos y entregados por organización';
COMMENT ON TABLE historial IS 'Registro de cambios de estado de paquetes';

COMMENT ON COLUMN paquetes.entrega_a IS 'A quién se entregó el paquete (ej: doméstica, residente, familiar)';
COMMENT ON COLUMN paquetes.deleted_at IS 'Soft delete - timestamp de eliminación';
COMMENT ON COLUMN domicilios.deleted_at IS 'Soft delete - timestamp de eliminación';

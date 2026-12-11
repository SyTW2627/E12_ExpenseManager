import { Schema, model, Document } from 'mongoose';
import bcrypt from 'bcrypt';
import validator from 'validator';

interface UserDocumentInterface extends Document {
  name: string;
  email: string;
  password: string;
  trustScore: number;
  avatar: string;
  createdAt: Date;
  updatedAt: Date;
  comparePassword(candidatePassword: string): Promise<boolean>;
}

const UserSchema = new Schema<UserDocumentInterface>({
  name: {
    type: String,
    required: [true, "El nombre es obligatorio"],
    trim: true,
  },
  email: {
    type: String,
    required: [true, "El correo electrónico es obligatorio"],
    unique: true,
    lowercase: true,
    trim: true,
    validate(value: string) {
      if (!validator.default.isEmail(value)) {
        throw new Error('Email is invalid');
      }
    }
  },
  password: {
    type: String,
    required: [true, "La contraseña es obligatoria"],
    minlength: [6, "La contraseña debe contener al menos 6 caracteres"],
  },
  trustScore: {
    type: Number,
    default: 0, // Un usuario nuevo empieza sin actividad, con confianza 0
    min: [0, "El nivel de confianza no puede ser menor que 0"],
    max: [100, "El nivel de confianza no puede ser mayor que 100"],
  },
  // Foto de perfil en formato data URL (data:image/...;base64,...). Cadena vacía si no tiene foto.
  avatar: {
    type: String,
    default: '',
  },
}, { timestamps: true, }); // Creación automática de createdAt y updatedAt

// Hash sobre la contraseña antes de guardarla
UserSchema.pre('save', async function () {
  // Se aplica el hash si la contraseña es nueva o se ha modificado
  if (!this.isModified('password')) return;

  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

// Método para comparar las contraseñas en el login
UserSchema.methods.comparePassword = async function (candidatePassword: string): Promise<boolean> {
  return bcrypt.compare(candidatePassword, this.password);
};

// Oculta el hash antes de devolver el JSON
UserSchema.set('toJSON', {
  transform: (_, ret) => {
    const { password, __v, ...userWithoutSensitiveData } = ret;
    return userWithoutSensitiveData;
  },
});

export const User = model<UserDocumentInterface>('User', UserSchema);
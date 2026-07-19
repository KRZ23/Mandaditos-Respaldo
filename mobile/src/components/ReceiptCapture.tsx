import React from 'react'
import { View, Text, Image, TouchableOpacity, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { clay, clayShadow, radius } from '../theme/claymorphism'

interface ReceiptCaptureProps {
  onImageSelected: (uri: string) => void
  hasImage?: boolean
  imageUri?: string
}

export const ReceiptCapture = ({
  onImageSelected,
  hasImage = false,
  imageUri,
}: ReceiptCaptureProps) => {
  const handlePress = () => {
    // Mock URI — real camera/picker integration later
    onImageSelected('mock://receipt-photo.jpg')
  }

  if (hasImage && imageUri) {
    return (
      <TouchableOpacity style={styles.hasImage} onPress={handlePress}>
        <Image source={{ uri: imageUri }} style={styles.thumbnail} />
      </TouchableOpacity>
    )
  }

  return (
    <TouchableOpacity style={styles.button} onPress={handlePress}>
      <Ionicons name="camera-outline" size={32} color={Colors.textSecondary} />
      <Text style={styles.label}>Subir foto del ticket</Text>
    </TouchableOpacity>
  )
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    borderWidth: 2,
    borderColor: Colors.border,
    borderStyle: 'dashed',
    paddingVertical: 32,
    paddingHorizontal: 16,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.textSecondary,
    marginTop: 8,
  },
  hasImage: {
    borderRadius: radius.lg,
    overflow: 'hidden',
    ...clayShadow,
  },
  thumbnail: {
    width: '100%',
    height: 200,
    borderRadius: radius.sm,
  },
})

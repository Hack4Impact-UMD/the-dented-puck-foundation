import React, { useState } from 'react';
import { useRouter } from 'expo-router';
import { Text, View, Image, StatusBar, ScrollView, Platform, KeyboardAvoidingView, SafeAreaView } from 'react-native';
import { app } from '@/firebase';
import { AuthButton } from '@/components/auth/AuthButton';
const logo = require('../assets/images/brand/bg_removed.png');


export default function HomeScreen() {
  const router = useRouter();

  return (
    <View className="flex-1 bg-black">
          <StatusBar />
     
       <SafeAreaView style={{ flex: 1 }}>

        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={{ flex: 1 }}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerClassName="flex-grow px-4 pt-6 pb-6"
          >
            <View className="flex-1 items-center justify-center pb-6">
          <Image
            source={logo}
            style={{ width: "50%", height: undefined, aspectRatio: 1 }}
            resizeMode="contain"
          />

          <Text className="text-3xl font-bold text-white text-center mt-6">
            Your team,{"\n"}all in one place
          </Text>
            </View>
            <View className="w-full gap-4 mt-auto" >
              <AuthButton
                label="Sign Up"
                loadingLabel="Opening sign up…"
                screenReaderLabel="Sign up"
                screenReaderHint="Opens the sign up screen to create a new account"
                onPress={() => {router.push('/auth/signup')}}
              />
            <AuthButton
                label="Log In"
                loadingLabel="Opening log in"
                screenReaderLabel="Log in"
                screenReaderHint="Opens the log in screen for an existing account"
                onPress={() => {router.push('/auth/login')}}
                variant="tertiary"
            />
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
      
    </View>
  );
}

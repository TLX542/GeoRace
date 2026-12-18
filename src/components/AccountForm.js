import React, { useRef, useState } from 'react';
import { ActivityIndicator, Image, Keyboard, KeyboardAvoidingView, Platform, Pressable,
  ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors as C } from '../theme';
import { useAuthStore } from '../stores/authStore';

const messages = {
  'Username is already taken': 'Ce pseudo est déjà pris. Choisis-en un autre.',
  'Email is already registered': 'Cette adresse est déjà utilisée. Tu peux te connecter.',
  'Invalid email or password': 'Adresse e-mail ou mot de passe incorrect.',
  'Internal server error': 'Le serveur a rencontré un problème. Réessaie dans un instant.',
};

function Field({ icon, label, inputRef, children, ...props }) {
  const [focus,setFocus] = useState(false);
  return (
    <View style={{gap:7}}>
      <Text style={s.label}>{label}</Text>
      <View style={[s.input,focus && {borderColor:C.accent}]}>
        <Ionicons name={icon} color={focus ? C.accent : C.secondary} size={20}/>
        <TextInput ref={inputRef} accessibilityLabel={label} style={s.text} selectionColor={C.accent}
          autoCorrect={false} autoCapitalize="none" placeholderTextColor={C.muted}
          onFocus={()=>setFocus(true)} onBlur={()=>setFocus(false)} {...props}/>
        {children}
      </View>
    </View>
  );
}

export default function AccountForm({ signup=false, onSwitch, onDemo, onIntro, email, setEmail }) {
  const login=useAuthStore(s=>s.login);
  const register=useAuthStore(s=>s.register);
  const [name,setName]=useState('');
  const [password,setPassword]=useState('');
  const [visible,setVisible]=useState(false);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const pending=useRef(false);
  const userRef=useRef(null);
  const passRef=useRef(null);
  const change=setter=>value=>{setError('');setter(value);};

  const submit=async()=>{
    if(pending.current)return;
    const address=email.trim();
    if(!address.includes('@') || address.length>254)return setError('Vérifie ton adresse e-mail.');
    if(signup && !name.trim())return setError('Choisis un pseudo pour les classements.');
    if(password.length<8 || password.length>200)return setError('Le mot de passe doit contenir entre 8 et 200 caractères.');
    Keyboard.dismiss();
    pending.current=true;
    setBusy(true);
    setError('');
    try {
      const result=signup ? await register(address,name.trim(),password) : await login(address,password);
      if(!result.ok) setError(messages[result.error] || result.error || 'Réessaie dans un instant.');
    } catch {
      setError('Connexion impossible. Réessaie dans un instant.');
    } finally {
      pending.current=false;
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS==='ios'?'padding':undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={s.page}>
        <View style={s.top}>
          <Image source={require('../../assets/georace.png')} resizeMode="contain" accessibilityLabel="GeoRace" style={s.logo}/>
          <Pressable disabled={busy} onPress={onIntro} accessibilityRole="button" style={s.link}>
            <Text style={s.hint}>Découvrir</Text>
            <Ionicons name="play-circle-outline" size={19} color={C.secondary}/>
          </Pressable>
        </View>
        <View style={{gap:8,marginBottom:10}}>
          <Text style={s.title}>{signup ? 'Crée ton compte' : 'Bon retour'}<Text style={{color:C.accent}}>!</Text></Text>
          <Text style={s.hint}>{signup ? 'Ton pseudo sera visible par les autres coureurs.' : 'Retrouve tes parcours et tes défis entre amis.'}</Text>
        </View>
        <Field icon="mail-outline" label="Adresse e-mail" keyboardType="email-address" autoComplete="email"
          value={email} onChangeText={change(setEmail)} editable={!busy} placeholder="toi@exemple.com"
          returnKeyType="next" submitBehavior="submit" onSubmitEditing={()=> (signup ? userRef : passRef).current?.focus()}/>
        {signup && <Field icon="person-outline" label="Pseudo" placeholder="Ton nom de coureur" inputRef={userRef}
          value={name} onChangeText={change(setName)} editable={!busy} maxLength={50}
          returnKeyType="next" submitBehavior="submit" onSubmitEditing={()=>passRef.current?.focus()}/>}
        <Field icon="lock-closed-outline" label="Mot de passe" inputRef={passRef} secureTextEntry={!visible}
          autoComplete={signup?'new-password':'current-password'} placeholder={signup?'8 caractères minimum':'Ton mot de passe'}
          value={password} editable={!busy} onChangeText={change(setPassword)} returnKeyType="done" onSubmitEditing={submit}>
          <Pressable accessibilityRole="button" accessibilityLabel={visible?'Masquer le mot de passe':'Afficher le mot de passe'}
            onPress={()=>setVisible(v=>!v)} style={s.eye}>
            <Ionicons name={visible?'eye-off-outline':'eye-outline'} color={C.secondary} size={22}/>
          </Pressable>
        </Field>
        {!!error && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.error}>{error}</Text>}
        <Pressable accessibilityRole="button" disabled={busy} accessibilityState={{busy,disabled:busy}} onPress={submit}
          style={({pressed})=>[s.action,pressed && {backgroundColor:C.pressed},busy && {opacity:0.65}]}>
          {busy && <ActivityIndicator color={C.background}/>}
          <Text style={s.button}>{signup ? busy?'Création…':'Créer mon compte' : busy?'Connexion…':'Se connecter'}</Text>
          {!busy && <Ionicons name="arrow-forward" size={21} color={C.background}/>}
        </Pressable>
        <Pressable accessibilityRole="button" disabled={busy} onPress={onSwitch} style={s.link}>
          <Text style={s.hint}>{signup?'Déjà inscrit ?':'Première visite ?'} <Text style={s.accent}>{signup?'Se connecter':'Créer un compte'}</Text></Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={busy} onPress={onDemo} style={s.demo}>
          <Ionicons name="play-circle" size={26} color={C.accent}/>
          <View style={{flex:1,gap:3}}>
            <Text style={s.label}>Essayer en mode démo</Text>
            <Text style={{fontSize:12,color:C.secondary}}>Sans compte · Données fictives</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={C.secondary}/>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s=StyleSheet.create({
  page:{flexGrow:1,justifyContent:'center',gap:16,padding:24,width:'100%',maxWidth:490,alignSelf:'center'},
  top:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:10},
  logo:{width:'58%',height:56},
  title:{fontSize:34,fontWeight:'900',letterSpacing:-1.3,color:C.text},
  hint:{color:C.secondary,fontSize:14,lineHeight:20},
  label:{fontSize:15,fontWeight:'600',color:C.text},
  input:{flexDirection:'row',gap:12,alignItems:'center',backgroundColor:C.surface,borderWidth:1,
    borderRadius:16,borderColor:C.border,paddingLeft:14,paddingRight:6},
  text:{minHeight:54,fontSize:16,color:C.text,flex:1},
  eye:{height:46,width:44,alignItems:'center',justifyContent:'center'},
  error:{backgroundColor:C.dangerSurface,color:C.dangerText,padding:13,borderRadius:14,lineHeight:20},
  action:{marginTop:6,backgroundColor:C.accent,minHeight:56,borderRadius:30,flexDirection:'row',gap:10,alignItems:'center',justifyContent:'center'},
  button:{color:C.background,fontSize:17,fontWeight:'800'},
  link:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6,minHeight:44},
  accent:{color:C.accent,fontWeight:'700'},
  demo:{flexDirection:'row',gap:12,alignItems:'center',backgroundColor:C.selected,borderRadius:20,padding:16},
});

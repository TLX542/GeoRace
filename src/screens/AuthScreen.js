import React, { useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { colors as C } from '../theme';
import Onboarding from './Onboarding';
import LoginScreen from './LoginScreen';
import RegisterScreen from './RegisterScreen';

const SEEN = 'georace:onboarding:v1';

export default function AuthScreen({ onDemo }) {
  const [mode,setMode]=useState(null);
  const [email,setEmail]=useState('');

  useEffect(()=>{
    let live=true;
    AsyncStorage.getItem(SEEN).then(seen=>{
      if(live)setMode(seen ? 'login':'intro');
    }).catch(()=>{if(live)setMode('login');});
    return ()=>{live=false;};
  },[]);

  const finish=next=>{
    AsyncStorage.setItem(SEEN,'1').catch(()=>{});
    if(next==='demo')onDemo();
    else setMode(next);
  };
  if(!mode)return <ActivityIndicator style={{flex:1}} color={C.accent}/>;
  if(mode==='intro')return <Onboarding onDemo={()=>finish('demo')} onLogin={()=>finish('login')}
    onRegister={()=>finish('register')}/>;
  const Form=mode==='login'?LoginScreen:RegisterScreen;
  return <Form email={email} setEmail={setEmail} onDemo={onDemo} onIntro={()=>setMode('intro')}
    onSwitch={()=>setMode(mode==='login'?'register':'login')}/>;
}
import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, Animated, Easing, Image, Pressable, ScrollView,
  StyleSheet, Text, View, useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors as C } from '../theme';

const slides = [
  ['01   /   PARCOURS', 'Ton parcours,', 'ton départ.', 'Choisis un tracé ou enregistre le tien. Les checkpoints te guident jusqu’à l’arrivée.'],
  ['02   /   GHOST RACE', 'Même tracé,', 'autre moment.', 'Le ghost rejoue la course de ton adversaire. Suis ton avance ou ton retard en direct, même si vous courez à des heures différentes.'],
  ['03   /   REVANCHE', 'Un chrono', 'à battre.', 'Compare tes temps de passage, retrouve tes amis au classement et prends ta revanche quand tu veux.'],
];

function Artwork({ index, progress, spin }) {
  if (index === 0) {
    return (
      <View style={s.art}>
        {[214, 174, 134].map(size => (
          <View key={size} style={[s.ring, { width:size, height:size, borderRadius:size/2 }]} />
        ))}
        {[0, 1].map(i => {
          const size = i ? 174 : 214;
          const angle = i ? 105 : 40;
          const rotate = spin.interpolate({inputRange:[0,1],outputRange:[angle+'deg',(angle+360)+'deg']});
          return (
            <Animated.View key={i} style={{position:'absolute', width:size, height:size, transform:[{rotate}]}}>
              <View style={[s.dot,{backgroundColor:i ? C.text : C.accent}]} />
            </Animated.View>
          );
        })}
        <Image source={require('../../assets/icon.png')} style={{width:110,height:110}}/>
      </View>
    );
  }
  if (index === 1) {
    return (
      <View style={s.art}>
        <View style={s.panel}>
          <Text style={s.small}>EXEMPLE DE DUEL  ·  5 KM</Text>
          {['Ton temps','Ghost'].map((name,i)=>(
            <View key={name} style={{gap:9}}>
              <View style={s.between}>
                <Text style={s.label}>{name}</Text>
                <Text style={[s.time,{color:i ? C.text : C.accent}]}>{i ? '24:18' : '23:52'}</Text>
              </View>
              <View style={s.line}>
                <Animated.View style={{height:6,borderRadius:6,backgroundColor:i ? C.text : C.accent,
                  width:progress.interpolate({inputRange:[0,1],outputRange:['0%',i?'98.2%':'100%']})}}/>
              </View>
            </View>
          ))}
          <Text style={s.small}>26 SECONDES D’AVANCE</Text>
        </View>
      </View>
    );
  }
  return (
    <View style={[s.art,{flexDirection:'row',alignItems:'flex-end',gap:7,paddingBottom:16}]}>
      {[2,1,3].map(place=>(
        <Animated.View key={place} style={[s.step, {backgroundColor:place===1 ? C.accent : C.surface,
          height:progress.interpolate({inputRange:[0,1],outputRange:[60,222-place*38]})}]}>
          {place===1 && <Ionicons name="trophy" size={32} color={C.background}/>}
          <Text style={[s.place, {color:place===1 ? C.background : C.text}]}>{place}</Text>
        </Animated.View>
      ))}
    </View>
  );
}

export default function Onboarding({ onLogin, onRegister, onDemo, onClose }) {
  const [index, setIndex] = useState(0);
  const [reduce, setReduce] = useState(true);
  const progress = useRef(new Animated.Value(1)).current;
  const spin = useRef(new Animated.Value(0)).current;
  const scroll = useRef(null);
  const {height} = useWindowDimensions();
  const touch = useRef(null);
  const [tag,title,accent,body] = slides[index];
  const last = index === slides.length-1;

  useEffect(()=>{
    let live=true;
    AccessibilityInfo.isReduceMotionEnabled().then(v=>{if(live)setReduce(v);}).catch(()=>{});
    const sub=AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return ()=>{live=false; sub.remove();};
  },[]);

  useEffect(()=>{
    scroll.current?.scrollTo({y:0,animated:false});
    if(reduce){progress.setValue(1);return;}
    progress.setValue(0);
    const enter=Animated.timing(progress,{toValue:1,duration:550,easing:Easing.out(Easing.cubic),useNativeDriver:false});
    const orbit=Animated.loop(Animated.timing(spin,{toValue:1,duration:6000,easing:Easing.linear,useNativeDriver:true}));
    enter.start();
    if(index===0) orbit.start();
    return ()=>{enter.stop();orbit.stop();spin.setValue(0);};
  },[index,reduce,progress,spin]);

  return (
    <ScrollView ref={scroll} contentContainerStyle={s.page} showsVerticalScrollIndicator={false}>
      <View style={s.between}>
        <Image source={require('../../assets/georace.png')} resizeMode="contain" style={{width:165,height:50}} accessibilityLabel="GeoRace"/>
        <Pressable accessibilityRole="button" onPress={onClose || onLogin} style={s.link}>
          <Text style={s.label}>{onClose ? 'Fermer' : 'Connexion'}</Text>
        </Pressable>
      </View>
      <View style={{flexGrow:1,justifyContent:'center',gap:20}}
        onTouchStart={e=>{touch.current=e.nativeEvent;}}
        onTouchEnd={e=>{
          if(!touch.current)return;
          const dx=e.nativeEvent.pageX-touch.current.pageX;
          const dy=e.nativeEvent.pageY-touch.current.pageY;
          if(Math.abs(dx)>55 && Math.abs(dx)>Math.abs(dy)*1.5)
            setIndex(Math.max(0,Math.min(slides.length-1,index+(dx<0?1:-1))));
        }}>
        <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={{opacity:progress,transform:[{translateY:progress.interpolate({inputRange:[0,1],outputRange:[18,0]})}]}}>
          <Artwork index={index} progress={progress} spin={spin}/>
        </Animated.View>
        <View accessible accessibilityLiveRegion="polite" style={{gap:12}}>
          <Text style={s.small}>{tag}</Text>
          <Text style={[s.title,{fontSize:height<720?35:43}]}>{title}{'\n'}<Text style={{color:C.accent}}>{accent}</Text></Text>
          <Text style={s.body}>{body}</Text>
        </View>
      </View>
      <View style={{flexDirection:'row',gap:7}}>
        {slides.map(([key],i)=><Pressable key={key} accessibilityRole="button" accessibilityLabel={'Étape '+(i+1)+' sur 3'}
          accessibilityState={{selected:index===i}} onPress={()=>setIndex(i)} style={{flex:1,paddingVertical:14}}>
          <View style={[s.line,{height:4,backgroundColor:i<=index?C.accent:C.border}]}/>
        </Pressable>)}
      </View>
      <View style={{flexDirection:'row',gap:10}}>
        {index>0 && <Pressable accessibilityRole="button" accessibilityLabel="Précédent" onPress={()=>setIndex(index-1)} style={s.back}>
          <Ionicons name="arrow-back" size={22} color={C.text}/>
        </Pressable>}
        <Pressable accessibilityRole="button" onPress={last ? onClose || onRegister : ()=>setIndex(index+1)}
          style={({pressed})=>[s.action,pressed && {backgroundColor:C.pressed}]}>
          <Text style={{fontWeight:'800',fontSize:16,color:C.background}}>{last ? onClose ? 'Terminer' : 'Créer mon compte' : 'Continuer'}</Text>
          <Ionicons name="arrow-forward" size={21} color={C.background}/>
        </Pressable>
      </View>
      {onDemo && <Pressable accessibilityRole="button" style={s.link} onPress={onDemo}>
        <Text style={s.label}>Essayer en mode démo</Text>
      </Pressable>}
    </ScrollView>
  );
}

const s=StyleSheet.create({
  page:{flexGrow:1,width:'100%',maxWidth:500,alignSelf:'center',paddingHorizontal:24,paddingVertical:12,gap:12},
  between:{flexDirection:'row',justifyContent:'space-between',alignItems:'center'},
  link:{minHeight:46,alignItems:'center',justifyContent:'center'},
  label:{fontSize:15,color:C.text,fontWeight:'600'},
  small:{fontSize:11,color:C.accent,fontWeight:'800',letterSpacing:1.6},
  title:{fontWeight:'900',letterSpacing:-1.6,color:C.text},
  body:{fontSize:16,lineHeight:24,color:C.secondary},
  art:{height:232,alignItems:'center',justifyContent:'center'},
  ring:{position:'absolute',borderColor:'#255155',borderWidth:1.5},
  dot:{width:16,height:16,borderRadius:8,alignSelf:'center',marginTop:-8},
  panel:{backgroundColor:C.surface,width:'100%',borderWidth:1,borderColor:C.border,borderRadius:24,padding:19,gap:15},
  line:{backgroundColor:C.border,height:6,borderRadius:6},
  time:{fontSize:26,fontWeight:'800',fontVariant:['tabular-nums']},
  step:{width:'27%',borderRadius:18,alignItems:'center',justifyContent:'center',gap:6},
  place:{fontSize:34,fontWeight:'900'},
  back:{width:56,height:56,backgroundColor:C.surface,borderRadius:28,alignItems:'center',justifyContent:'center'},
  action:{flex:1,minHeight:56,backgroundColor:C.accent,borderRadius:28,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:12},
});
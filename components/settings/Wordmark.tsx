import React from 'react';
import { Text, useWindowDimensions } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { type } from '../../constants/theme';
export function Wordmark({width}: {width?:number}) {
  const {colors, dark} = useTheme();
  const {width:screenW}=useWindowDimensions();
  const w=width ?? Math.min(220,Math.round(screenW*0.5));
  return <Text accessibilityLabel="Kitsura" style={{...type.brand,color:dark ? colors.accent : colors.text,fontSize:Math.min(32,w/4.8),letterSpacing:2,textAlign:'center'}}>KITSURA</Text>;
}
